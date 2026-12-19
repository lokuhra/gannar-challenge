import type { SimulationConfig, SimulationReport } from 'simulator';
import type { StartSimulationRequest } from './limits';
import { toSimulationConfig } from './simulation-config';

export type SimulationState = 'idle' | 'running' | 'stopping' | 'finished' | 'stopped' | 'failed';

export interface SimulationResult {
  requests: number;
  accepted: number;
  rejected: number;
  replays: number;
  errors: number;
  p99Ms: number;
  reconciliationOk: boolean;
}

export interface SimulationStatus {
  state: SimulationState;
  /** Wallet requests sent so far. */
  sent: number;
  startedAt: string | null;
  /** Planned length of the run. */
  durationMs: number;
  elapsedMs: number;
  result: SimulationResult | null;
  /** Generic code only: internal error text never reaches the browser. */
  errorCode: 'SIMULATION_FAILED' | null;
}

export class SimulationBusyError extends Error {
  override readonly name = 'SimulationBusyError';
  constructor() {
    super('A simulation is already running');
  }
}

/** Pause between the end of a run and the next one (T40 finding S3): anyone with the demo operator can start one. */
export const SIMULATION_COOLDOWN_MS = 30_000;

export class SimulationCooldownError extends Error {
  override readonly name = 'SimulationCooldownError';
  constructor(readonly retryAfterSeconds: number) {
    super('A simulation has just ended');
  }
}

export interface SimulationManagerOptions {
  run: (
    config: SimulationConfig,
    deps: { signal: AbortSignal; onProgress: (progress: { sent: number }) => void },
  ) => Promise<SimulationReport>;
  now?: () => number;
  seed?: () => number;
}

type Listener = (status: SimulationStatus) => void;

const PROGRESS_NOTIFY_MS = 250;
const SEED_RANGE = 2 ** 31;

function summarize(report: SimulationReport): SimulationResult {
  const { summary, reconciliation } = report;
  return {
    requests: summary.requests,
    accepted: summary.accepted,
    rejected: summary.rejected,
    replays: summary.replays,
    errors: Object.values(summary.errors).reduce((total, count) => total + count, 0),
    p99Ms: summary.latencyMs.p99,
    reconciliationOk: reconciliation.ok,
  };
}

/** Runs at most one simulation at a time and exposes its progress; the single owner of the run. */
export class SimulationManager {
  private readonly now: () => number;
  private readonly seed: () => number;
  private readonly listeners = new Set<Listener>();
  private state: SimulationState = 'idle';
  private sent = 0;
  private startedAtMs = 0;
  private durationMs = 0;
  private finishedAtMs = 0;
  private result: SimulationResult | null = null;
  private errorCode: SimulationStatus['errorCode'] = null;
  private controller: AbortController | null = null;
  private lastNotifyMs = 0;

  constructor(private readonly options: SimulationManagerOptions) {
    this.now = options.now ?? Date.now;
    this.seed = options.seed ?? (() => Math.floor(Math.random() * SEED_RANGE));
  }

  start(request: StartSimulationRequest): SimulationStatus {
    if (this.state === 'running' || this.state === 'stopping') throw new SimulationBusyError();
    const wait =
      this.state === 'idle' ? 0 : this.finishedAtMs + SIMULATION_COOLDOWN_MS - this.now();
    if (wait > 0) throw new SimulationCooldownError(Math.ceil(wait / 1000));
    const config = toSimulationConfig(request, this.seed());
    const controller = new AbortController();
    this.controller = controller;
    this.state = 'running';
    this.sent = 0;
    this.result = null;
    this.errorCode = null;
    this.startedAtMs = this.now();
    this.finishedAtMs = 0;
    this.durationMs = config.durationMs;
    this.lastNotifyMs = this.startedAtMs;
    this.options
      .run(config, {
        signal: controller.signal,
        onProgress: ({ sent }) => {
          this.sent = sent;
          const at = this.now();
          if (at - this.lastNotifyMs >= PROGRESS_NOTIFY_MS) this.notify();
        },
      })
      .then(
        (report) => {
          this.result = summarize(report);
          this.finish(controller.signal.aborted ? 'stopped' : 'finished');
        },
        () => {
          this.errorCode = 'SIMULATION_FAILED';
          this.finish('failed');
        },
      );
    this.notify();
    return this.status();
  }

  stop(): SimulationStatus {
    if (this.state === 'running') {
      this.state = 'stopping';
      this.controller?.abort();
      this.notify();
    }
    return this.status();
  }

  status(): SimulationStatus {
    const live = this.state === 'running' || this.state === 'stopping';
    const end = live ? this.now() : this.finishedAtMs;
    return {
      state: this.state,
      sent: this.sent,
      startedAt: this.startedAtMs === 0 ? null : new Date(this.startedAtMs).toISOString(),
      durationMs: this.durationMs,
      elapsedMs: this.startedAtMs === 0 ? 0 : Math.max(0, end - this.startedAtMs),
      result: this.result,
      errorCode: this.errorCode,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private finish(state: 'finished' | 'stopped' | 'failed'): void {
    this.state = state;
    this.finishedAtMs = this.now();
    this.controller = null;
    this.notify();
  }

  private notify(): void {
    this.lastNotifyMs = this.now();
    const status = this.status();
    for (const listener of this.listeners) listener(status);
  }
}
