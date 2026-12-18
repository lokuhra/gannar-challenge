import { describe, expect, it } from 'vitest';
import { reportRiskEvent, RISK_UPDATE_RETRY } from '../../src/wallet/risk-events';

// T40a item 3 (D111, D121): the risk update runs after the money transaction committed. A failed
// update used to be logged and dropped, so one transient error (deadlock, lost connection) lost
// the event from the counters. It is now retried a bounded number of times; each attempt is its
// own transaction, so a failed attempt left nothing behind. It still never fails the answer.
const NO_WAIT = { ...RISK_UPDATE_RETRY, delayMs: (): number => 0 };

function failingTimes(failures: number): { calls: () => number; update: () => Promise<void> } {
  let count = 0;
  return {
    calls: () => count,
    update: async () => {
      count += 1;
      await Promise.resolve();
      if (count <= failures) throw new Error(`transient failure ${String(count)}`);
    },
  };
}

describe('T40a: a failed risk update is retried', () => {
  it('retries a transient failure until the update succeeds', async () => {
    const update = failingTimes(2);
    await expect(reportRiskEvent('reserve', update.update, NO_WAIT)).resolves.toBeUndefined();
    expect(update.calls()).toBe(3);
  });

  it('stops after the bounded number of attempts and never throws', async () => {
    const update = failingTimes(Number.POSITIVE_INFINITY);
    await expect(reportRiskEvent('settle', update.update, NO_WAIT)).resolves.toBeUndefined();
    expect(update.calls()).toBe(RISK_UPDATE_RETRY.attempts);
  });

  it('runs a successful update once', async () => {
    const update = failingTimes(0);
    await reportRiskEvent('reserve', update.update, NO_WAIT);
    expect(update.calls()).toBe(1);
  });

  it('uses at least three attempts and a short backoff in production', () => {
    expect(RISK_UPDATE_RETRY.attempts).toBeGreaterThanOrEqual(3);
    const total = Array.from({ length: RISK_UPDATE_RETRY.attempts - 1 }, (_, index) =>
      RISK_UPDATE_RETRY.delayMs(index + 1),
    ).reduce((sum, delay) => sum + delay, 0);
    expect(total).toBeLessThanOrEqual(500);
  });
});
