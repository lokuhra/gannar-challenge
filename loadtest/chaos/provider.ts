// The "provider" side of the crash test (T15, spec 003 CA-8): sends calls at a paced rate, records
// which ones were answered, and replays the unanswered ones (and a checkpoint window of answered
// ones) with the SAME idempotency keys and payloads. Transport-agnostic: the stack run uses HTTP,
// the Vitest test an in-memory wallet. No dependencies.
import type { Call } from './plan.ts';

/** A final answer (2xx or a refusal) or no answer (5xx, 408/429, timeout, connection error). */
export type Answer =
  | { readonly kind: 'answered'; readonly status: number; readonly body: Record<string, unknown> }
  | { readonly kind: 'unanswered'; readonly reason: string };

export type Transport = (call: Call) => Promise<Answer>;

/** 5xx, 408 and 429 mean "not processed or not known": the provider must send it again. */
export function classify(status: number, body: Record<string, unknown>): Answer {
  if (status >= 500 || status === 408 || status === 429 || status === 0) {
    return { kind: 'unanswered', reason: `HTTP ${status.toString()}` };
  }
  return { kind: 'answered', status, body };
}

export interface Delivery {
  readonly call: Call;
  attempts: number;
  /** ms since the run started, of the first send and of the final answer. */
  firstSentAt: number;
  answeredAt: number | null;
  answer: Answer | null;
  /** Answers to re-sends of an already answered call (checkpoint window replay). */
  readonly replayAnswers: Answer[];
}

export interface BatchOptions {
  /** Target calls per second for the paced part (Infinity: as fast as maxInFlight allows). */
  readonly ratePerSecond: number;
  readonly maxInFlight: number;
  /** Called for every final 2xx answer; may return follow-up calls (e.g. the late debit). */
  readonly onAnswered?: (delivery: Delivery) => readonly Call[];
  /** Called each time a call is handed to the transport (progress, kill triggers). */
  readonly onSent?: (call: Call) => void;
}

/** Every call of the run by key; the single source of what the provider knows. */
export class DeliveryLog {
  readonly deliveries = new Map<string, Delivery>();
  readonly startedAt: number;
  readonly clock: () => number;

  constructor(clock: () => number = Date.now) {
    this.clock = clock;
    this.startedAt = clock();
  }

  elapsed(): number {
    return this.clock() - this.startedAt;
  }

  record(call: Call): Delivery {
    const existing = this.deliveries.get(call.key);
    if (existing) return existing;
    const delivery: Delivery = {
      call,
      attempts: 0,
      firstSentAt: this.elapsed(),
      answeredAt: null,
      answer: null,
      replayAnswers: [],
    };
    this.deliveries.set(call.key, delivery);
    return delivery;
  }

  unanswered(): Delivery[] {
    return [...this.deliveries.values()].filter((d) => d.answer?.kind !== 'answered');
  }

  /** Answered calls first sent in [from, to] ms: what a provider re-sends from its checkpoint. */
  answeredBetween(from: number, to: number): Delivery[] {
    return [...this.deliveries.values()].filter(
      (d) => d.answer?.kind === 'answered' && d.firstSentAt >= from && d.firstSentAt <= to,
    );
  }
}

async function deliver(
  log: DeliveryLog,
  transport: Transport,
  call: Call,
  options: BatchOptions,
): Promise<readonly Call[]> {
  const delivery = log.record(call);
  delivery.attempts += 1;
  const answer = await transport(call);
  if (delivery.answer?.kind === 'answered') {
    // A re-send of an answered call (checkpoint window): kept apart, the first answer stays.
    delivery.replayAnswers.push(answer);
    return [];
  }
  delivery.answer = answer;
  if (answer.kind !== 'answered') return [];
  delivery.answeredAt = log.elapsed();
  const isSuccess = answer.status >= 200 && answer.status < 300;
  return isSuccess ? (options.onAnswered?.(delivery) ?? []) : [];
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Sends `calls` at `ratePerSecond` with at most `maxInFlight` outstanding; follow-ups returned by
 * `onAnswered` jump the queue. Resolves when everything (follow-ups included) got a result, answer
 * or not. Unanswered calls are NOT retried here: the provider retries after the outage.
 */
export async function runBatch(
  log: DeliveryLog,
  transport: Transport,
  calls: readonly Call[],
  options: BatchOptions,
): Promise<void> {
  const queue = [...calls];
  const urgent: Call[] = [];
  const inFlight = new Set<Promise<void>>();
  const interval = Number.isFinite(options.ratePerSecond) ? 1000 / options.ratePerSecond : 0;
  const started = log.clock();
  let paced = 0;
  for (;;) {
    const next = urgent.shift() ?? queue.shift();
    if (next === undefined) {
      if (inFlight.size === 0) return;
      await Promise.race(inFlight);
      continue;
    }
    while (inFlight.size >= options.maxInFlight) await Promise.race(inFlight);
    const due = started + paced * interval - log.clock();
    if (due > 0) await sleep(due);
    paced += 1;
    options.onSent?.(next);
    const task: Promise<void> = deliver(log, transport, next, options).then((followUps) => {
      urgent.push(...followUps);
      inFlight.delete(task);
    });
    inFlight.add(task);
  }
}

export interface ReplayReport {
  readonly rounds: number;
  readonly unansweredResent: number;
  readonly answeredResent: number;
  readonly stillUnanswered: number;
}

/**
 * After the outage: re-send every unanswered call plus `window` (answered calls around the crash a
 * provider cannot tell apart), same keys and payloads, until all are answered or `maxRounds`.
 */
export async function replay(
  log: DeliveryLog,
  transport: Transport,
  window: readonly Delivery[],
  options: BatchOptions & { readonly maxRounds: number; readonly pauseMs: number },
): Promise<ReplayReport> {
  const fast: BatchOptions = { ...options, ratePerSecond: Infinity };
  await runBatch(
    log,
    transport,
    window.map((d) => d.call),
    fast,
  );
  let unansweredResent = 0;
  let rounds = 0;
  while (rounds < options.maxRounds) {
    const pending = log.unanswered();
    if (pending.length === 0) break;
    rounds += 1;
    unansweredResent += pending.length;
    await runBatch(
      log,
      transport,
      pending.map((d) => d.call),
      fast,
    );
    if (log.unanswered().length > 0) await sleep(options.pauseMs);
  }
  return {
    rounds,
    unansweredResent,
    answeredResent: window.length,
    stillUnanswered: log.unanswered().length,
  };
}
