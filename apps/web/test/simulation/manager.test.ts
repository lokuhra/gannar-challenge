import type { SimulationConfig, SimulationReport } from 'simulator';
import { describe, expect, it, vi } from 'vitest';
import type { StartSimulationRequest } from '../../features/simulation/limits';
import {
  SIMULATION_COOLDOWN_MS,
  SimulationBusyError,
  SimulationManager,
} from '../../features/simulation/manager';

const REQUEST: StartSimulationRequest = {
  ratePerSecond: 10,
  durationSeconds: 20,
  players: 5,
  mix: { casual: 1 },
  chaos: false,
};

const REPORT: SimulationReport = {
  seed: 7,
  summary: {
    requests: 120,
    accepted: 80,
    rejected: 30,
    rejectedByReason: { STAKE_ABOVE_LIMIT: 30 },
    replays: 4,
    errors: { '503:BUSY': 2 },
    latencyMs: { p50: 5, p95: 9, p99: 12.5, max: 30 },
    durationMs: 20_000,
  },
  reconciliation: {
    server: null,
    clientMismatches: 0,
    clientChecked: 5,
    clientSkipped: 0,
    ok: true,
  },
};

interface Deferred {
  resolve: (report: SimulationReport) => void;
  reject: (error: Error) => void;
  config: SimulationConfig;
  signal: AbortSignal;
  progress: (sent: number) => void;
}

function harness(): { manager: SimulationManager; runs: Deferred[]; clock: { now: number } } {
  const runs: Deferred[] = [];
  const clock = { now: 1_000 };
  const manager = new SimulationManager({
    now: () => clock.now,
    seed: () => 7,
    run: (config, deps) =>
      new Promise<SimulationReport>((resolve, reject) => {
        runs.push({
          resolve,
          reject,
          config,
          signal: deps.signal,
          progress: (sent) => {
            deps.onProgress({ sent });
          },
        });
      }),
  });
  return { manager, runs, clock };
}

describe('SimulationManager', () => {
  it('starts idle', () => {
    expect(harness().manager.status().state).toBe('idle');
  });

  it('starts a run with the capped config and reports it as running', () => {
    const { manager, runs } = harness();
    const status = manager.start(REQUEST);
    expect(status.state).toBe('running');
    expect(status.durationMs).toBe(20_000);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.config.seed).toBe(7);
    expect(runs[0]?.config.durationMs).toBe(20_000);
  });

  it('refuses a second run while one is active (one at a time)', () => {
    const { manager, runs } = harness();
    manager.start(REQUEST);
    expect(() => manager.start(REQUEST)).toThrow(SimulationBusyError);
    expect(runs).toHaveLength(1);
  });
});

describe('SimulationManager progress and end states', () => {
  it('tracks requests sent and elapsed time while running', () => {
    const { manager, runs, clock } = harness();
    manager.start(REQUEST);
    runs[0]?.progress(42);
    clock.now += 5_000;
    const status = manager.status();
    expect(status.sent).toBe(42);
    expect(status.elapsedMs).toBe(5_000);
  });

  it('finishes with the summary and reconciliation, and allows a new run after the cooldown', async () => {
    const { manager, runs, clock } = harness();
    manager.start(REQUEST);
    runs[0]?.resolve(REPORT);
    await vi.waitFor(() => {
      expect(manager.status().state).toBe('finished');
    });
    const result = manager.status().result;
    expect(result).toMatchObject({
      requests: 120,
      accepted: 80,
      rejected: 30,
      replays: 4,
      errors: 2,
      p99Ms: 12.5,
      reconciliationOk: true,
    });
    clock.now += SIMULATION_COOLDOWN_MS;
    expect(() => manager.start(REQUEST)).not.toThrow();
  });

  it.each(['finished', 'stopped', 'failed'])(
    'refuses a new run until the cooldown after a %s one is over (S3)',
    async (end) => {
      const { manager, runs, clock } = harness();
      manager.start(REQUEST);
      if (end === 'stopped') manager.stop();
      if (end === 'failed') runs[0]?.reject(new Error('boom'));
      else runs[0]?.resolve(REPORT);
      await vi.waitFor(() => {
        expect(manager.status().state).toBe(end);
      });
      clock.now += SIMULATION_COOLDOWN_MS - 1_500;
      expect(() => manager.start(REQUEST)).toThrow(
        expect.objectContaining({ name: 'SimulationCooldownError', retryAfterSeconds: 2 }),
      );
      expect(runs).toHaveLength(1);
      clock.now += 1_500;
      expect(manager.start(REQUEST).state).toBe('running');
    },
  );
});

describe('SimulationManager stop and failure', () => {
  it('stop aborts the run, reports stopping and then stopped', async () => {
    const { manager, runs } = harness();
    manager.start(REQUEST);
    const stopping = manager.stop();
    expect(stopping.state).toBe('stopping');
    expect(runs[0]?.signal.aborted).toBe(true);
    runs[0]?.resolve(REPORT);
    await vi.waitFor(() => {
      expect(manager.status().state).toBe('stopped');
    });
    expect(manager.status().result?.reconciliationOk).toBe(true);
  });

  it('stop on an idle manager changes nothing', () => {
    const { manager } = harness();
    expect(manager.stop().state).toBe('idle');
  });

  it('a failing run ends as failed with a generic code and no internal message', async () => {
    const { manager, runs } = harness();
    manager.start(REQUEST);
    runs[0]?.reject(new Error('connect ECONNREFUSED 10.0.0.5:3000'));
    await vi.waitFor(() => {
      expect(manager.status().state).toBe('failed');
    });
    const status = manager.status();
    expect(status.errorCode).toBe('SIMULATION_FAILED');
    expect(JSON.stringify(status)).not.toContain('ECONNREFUSED');
  });
});

describe('SimulationManager subscriptions', () => {
  it('notifies subscribers on state changes and stops after unsubscribe', async () => {
    const { manager, runs, clock } = harness();
    const seen: string[] = [];
    const unsubscribe = manager.subscribe((status) => {
      seen.push(status.state);
    });
    manager.start(REQUEST);
    runs[0]?.resolve(REPORT);
    await vi.waitFor(() => {
      expect(seen).toContain('finished');
    });
    unsubscribe();
    const count = seen.length;
    clock.now += SIMULATION_COOLDOWN_MS;
    manager.start(REQUEST);
    expect(seen).toHaveLength(count);
  });

  it('throttles progress notifications', () => {
    const { manager, runs, clock } = harness();
    const seen: number[] = [];
    manager.subscribe((status) => seen.push(status.sent));
    manager.start(REQUEST);
    seen.length = 0;
    for (let sent = 1; sent <= 100; sent += 1) runs[0]?.progress(sent);
    expect(seen.length).toBeLessThanOrEqual(1);
    clock.now += 1_000;
    runs[0]?.progress(101);
    expect(seen.at(-1)).toBe(101);
  });
});
