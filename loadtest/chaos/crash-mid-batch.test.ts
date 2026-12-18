// spec 003 CA-8: killing the service while it applies a batch of results loses and duplicates
// nothing after restart. The full proof runs on the T14 stack with 20,000 results, real SIGKILLs of
// the API replicas and of Postgres: `node loadtest/chaos/crash-mid-batch.ts` (evidence
// `*-T15-crash-mid-batch-pass.txt`, red run `*-T15-crash-mid-batch-red-FAIL.txt` with --naive).
// This file proves the harness itself, against an in-memory wallet: the plan and the provider
// expectation are right, unanswered and lost-answer calls are replayed with the same keys, and the
// verdict passes for an idempotent wallet but catches the duplicated money of a naive one and the
// lost money of a provider that does not replay.
import { describe, expect, it } from 'vitest';
import { MemoryWallet, type Fault } from './memory-wallet.ts';
import {
  buildPlan,
  cents,
  debitCall,
  expectedLedger,
  expectedTotals,
  money,
  reserveCall,
  settleCall,
  type BetPlan,
  type Call,
  type Plan,
} from './plan.ts';
import { DeliveryLog, classify, replay, runBatch, type Delivery } from './provider.ts';
import { allChecks, type Check } from './verdict.ts';

const plan = buildPlan({
  runId: 'test',
  playerCount: 60,
  betCount: 300,
  earlyShare: 0.3,
  eventCount: 7,
  seed: 15,
});

/** Logical clock: one tick per call handed to the wallet, so "2 s before the kill" is "N calls". */
function counter(): { now: () => number; tick: () => void } {
  let calls = 0;
  return { now: () => calls, tick: () => (calls += 1) };
}

/** Settles 100-139 hit a dead wallet, every 3rd of 140-169 is applied but its answer is lost. */
function crashFault(isCrashing: () => boolean): (call: Call, settleIndex: number) => Fault {
  return (_call, index) => {
    if (!isCrashing()) return 'none';
    if (index >= 100 && index < 140) return 'down';
    return index >= 140 && index < 170 && index % 3 === 0 ? 'crash-after-commit' : 'none';
  };
}

function lateDebits(source: Plan): (delivery: Delivery) => readonly Call[] {
  const byKey = new Map<string, BetPlan>(source.bets.map((bet) => [settleCall(bet).key, bet]));
  return (delivery) => {
    const bet = byKey.get(delivery.call.key);
    return bet?.isEarlySettle === true ? [debitCall(bet)] : [];
  };
}

interface RunResult {
  readonly checks: Check[];
  readonly wallet: MemoryWallet;
  readonly log: DeliveryLog;
}

async function crashRun(options: { isNaive: boolean; isReplaying: boolean }): Promise<RunResult> {
  let isCrashing = true;
  let settleIndex = 0;
  const clock = counter();
  const fault = crashFault(() => isCrashing);
  const wallet = new MemoryWallet(plan, {
    isNaive: options.isNaive,
    fault: (call) => {
      clock.tick();
      return call.key.startsWith('SETTLE:') ? fault(call, settleIndex++) : 'none';
    },
  });
  const setup = new DeliveryLog();
  await runBatch(setup, wallet.transport, plan.bets.map(reserveCall), {
    ratePerSecond: Infinity,
    maxInFlight: 16,
  });
  const charged = plan.bets.filter((bet) => !bet.isEarlySettle).map(debitCall);
  await runBatch(setup, wallet.transport, charged, { ratePerSecond: Infinity, maxInFlight: 16 });

  const log = new DeliveryLog(clock.now);
  const batch = { ratePerSecond: Infinity, maxInFlight: 8, onAnswered: lateDebits(plan) };
  await runBatch(log, wallet.transport, plan.bets.map(settleCall), batch);
  isCrashing = false; // the stack is back
  if (options.isReplaying) {
    const killAt =
      [...log.deliveries.values()].find((d) => d.answer?.kind === 'unanswered')?.firstSentAt ?? 0;
    await replay(log, wallet.transport, log.answeredBetween(killAt - 20, killAt), {
      ...batch,
      maxRounds: 5,
      pauseMs: 0,
    });
  }
  return { checks: allChecks(plan, log, wallet.side()), wallet, log };
}

const failing = (checks: readonly Check[]): string[] =>
  checks.filter((c) => !c.ok).map((c) => c.name);

describe('crash-mid-batch plan and provider expectation', () => {
  it('builds whole-unit stakes, exact payouts and 30% early settles, deterministically', () => {
    const again = buildPlan({
      runId: 'test',
      playerCount: 60,
      betCount: 300,
      earlyShare: 0.3,
      eventCount: 7,
      seed: 15,
    });
    expect(again).toEqual(plan);
    expect(plan.bets.filter((bet) => bet.isEarlySettle)).toHaveLength(90);
    for (const bet of plan.bets) {
      expect(bet.stake % 100n).toBe(0n);
      expect(bet.potentialPayout * 100n).toBe(bet.stake * bet.odds);
      if (bet.isEarlySettle) expect(bet.result).not.toBe('VOID');
    }
  });

  it('expects opening - charged stakes + payouts per player, VOID refunded', () => {
    const totals = expectedTotals(plan);
    const want = expectedLedger(plan);
    const sum = [...totals.values()].reduce((a, b) => a + b, 0n);
    expect(sum).toBe(60n * 100_00n - want.stakesCharged + want.payouts);
    expect(want.won + want.lost + want.voided).toBe(300);
  });

  it('round-trips money strings without floats', () => {
    expect(money(12_30n)).toBe('12.30');
    expect(money(-5n)).toBe('-0.05');
    expect(cents('12.3')).toBe(12_30n);
    expect(cents(money(987_654_321n))).toBe(987_654_321n);
  });

  it('treats 5xx, 408, 429 and no answer as unanswered, 2xx and refusals as answered', () => {
    for (const status of [0, 408, 429, 500, 502, 503])
      expect(classify(status, {}).kind).toBe('unanswered');
    for (const status of [200, 202, 400, 409, 422])
      expect(classify(status, {}).kind).toBe('answered');
  });
});

describe('spec 003 CA-8: crash mid-batch, replay with the same keys (harness)', () => {
  it('an idempotent wallet ends exactly as the provider expects after the replay', async () => {
    const { checks, log } = await crashRun({ isNaive: false, isReplaying: true });
    expect(failing(checks)).toEqual([]);
    const lostAnswers = [...log.deliveries.values()].filter(
      (d) =>
        d.attempts > 1 &&
        d.answer?.kind === 'answered' &&
        d.answer.body['idempotentReplay'] === true,
    );
    expect(lostAnswers.length).toBeGreaterThan(0); // applied before the crash, answer replayed
  });

  it('detects the duplicated payouts of a naive wallet (no idempotency key, no terminal guard)', async () => {
    const { checks } = await crashRun({ isNaive: true, isReplaying: true });
    expect(failing(checks)).toEqual(
      expect.arrayContaining([
        'wallet: no money movement applied twice (one ledger row per bet and kind)',
        'wallet: payouts paid exactly once (sum and per bet)',
        'two-sided: every wallet equals the provider expectation and holds nothing',
      ]),
    );
  });

  it('detects the lost results of a provider that does not replay unanswered calls', async () => {
    const { checks } = await crashRun({ isNaive: false, isReplaying: false });
    expect(failing(checks)).toEqual(
      expect.arrayContaining([
        'provider: every call answered',
        'wallet: every bet settled once with the provider result',
        'two-sided: every wallet equals the provider expectation and holds nothing',
      ]),
    );
  });
});
