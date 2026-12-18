// T17 (spec 005 CA-2, CA-3): the error window and the recovery time of an event are read from the
// witness provider's per-request timeline. This file proves the arithmetic of that reading.
import { describe, expect, it } from 'vitest';
import { measureEvent, successRate, type Sample } from './timeline.ts';

/** One request every 10 ms from 0 to `to` ms; `isFailing(at)` decides its outcome. */
function samples(to: number, isFailing: (at: number) => boolean, latency = 20): Sample[] {
  const result: Sample[] = [];
  for (let at = 0; at <= to; at += 10)
    result.push({ atMs: at, ok: !isFailing(at), latencyMs: latency });
  return result;
}

describe('successRate', () => {
  it('is the share of ok samples, 1 when there are none', () => {
    expect(successRate([])).toBe(1);
    expect(successRate(samples(990, (at) => at >= 900))).toBeCloseTo(0.9, 5);
  });
});

describe('measureEvent (CA-2, CA-3)', () => {
  it('reports no error window when nothing failed after the event', () => {
    const m = measureEvent(
      samples(5_000, () => false),
      { atMs: 1_000, until: 5_000 },
    );
    expect(m.failures).toBe(0);
    expect(m.errorWindowMs).toBe(0);
    expect(m.recoveryMs).toBe(0);
  });

  it('measures the window from the first to the last failure and the recovery from the event', () => {
    const m = measureEvent(
      samples(5_000, (at) => at >= 1_200 && at < 1_700),
      { atMs: 1_000, until: 5_000 },
    );
    expect(m.failures).toBe(50);
    expect(m.firstFailureAt).toBe(1_200);
    expect(m.lastFailureAt).toBe(1_690);
    expect(m.errorWindowMs).toBe(490);
    expect(m.recoveryMs).toBe(690);
  });

  it('ignores failures outside [event, until] and reports the p99 latency of the successes in it', () => {
    const all = samples(5_000, (at) => at < 500).map((s) =>
      s.atMs >= 1_000 && s.atMs <= 3_000 ? { ...s, latencyMs: 900 } : s,
    );
    const m = measureEvent(all, { atMs: 1_000, until: 3_000 });
    expect(m.failures).toBe(0);
    expect(m.p99LatencyMs).toBe(900);
  });
});
