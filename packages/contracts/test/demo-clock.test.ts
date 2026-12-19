import { describe, expect, it } from 'vitest';
import {
  HALF_REAL_MS,
  HALF_TIME_REAL_MS,
  MATCH_CLOCK_SPEED,
  MATCH_REAL_MS,
  type MatchClock,
  clockAt,
  matchMinute,
  realTimeOfMatchSecond,
} from '../src';

// T67: a match lasts 30 real minutes on an accelerated clock (10/3 match seconds per second).
const K = Date.UTC(2026, 11, 18, 20, 0, 0);

describe('the accelerated match clock', () => {
  it('lasts 30 real minutes: 13.5 of first half, 3 of half-time, 13.5 of second half', () => {
    expect(HALF_REAL_MS).toBe(13.5 * 60_000);
    expect(HALF_TIME_REAL_MS).toBe(3 * 60_000);
    expect(MATCH_REAL_MS).toBe(30 * 60_000);
    expect((HALF_REAL_MS / 1000) * MATCH_CLOCK_SPEED).toBeCloseTo(2700, 6);
  });

  it('walks through PRE, 1H, HT, 2H and FT at the exact boundaries', () => {
    const phase = (ms: number): string => clockAt(K, K + ms).phase;
    expect(phase(-1)).toBe('PRE');
    expect(phase(0)).toBe('1H');
    expect(phase(HALF_REAL_MS - 1)).toBe('1H');
    expect(phase(HALF_REAL_MS)).toBe('HT');
    expect(phase(HALF_REAL_MS + HALF_TIME_REAL_MS - 1)).toBe('HT');
    expect(phase(HALF_REAL_MS + HALF_TIME_REAL_MS)).toBe('2H');
    expect(phase(MATCH_REAL_MS - 1)).toBe('2H');
    expect(phase(MATCH_REAL_MS)).toBe('FT');
    expect(clockAt(K, K + MATCH_REAL_MS + 119_999).isFinished).toBe(false);
    expect(clockAt(K, K + MATCH_REAL_MS + 120_000).isFinished).toBe(true);
  });

  it('ticks in seconds (not whole minutes), freezes at half-time and at full time', () => {
    const at = (ms: number): MatchClock => clockAt(K, K + ms);
    expect(at(3_000).elapsedSeconds).toBe(10);
    expect(at(3_001).elapsedSeconds).toBe(10);
    expect(at(4_000).elapsedSeconds).toBe(13);
    expect(at(HALF_REAL_MS + 60_000)).toMatchObject({ elapsedSeconds: 2700, running: false });
    expect(at(HALF_REAL_MS + HALF_TIME_REAL_MS).elapsedSeconds).toBe(2700);
    expect(at(MATCH_REAL_MS + 30_000)).toMatchObject({ elapsedSeconds: 5400, running: false });
    expect(at(MATCH_REAL_MS - 1)).toMatchObject({ elapsedSeconds: 5399, running: true });
  });

  it('shows minute 45 at half-time and never more than 90', () => {
    expect(matchMinute(clockAt(K, K + 1_000))).toBe(1);
    expect(matchMinute(clockAt(K, K + HALF_REAL_MS - 1))).toBe(45);
    expect(matchMinute(clockAt(K, K + HALF_REAL_MS + 1))).toBe(45);
    expect(matchMinute(clockAt(K, K + HALF_REAL_MS + HALF_TIME_REAL_MS))).toBe(46);
    expect(matchMinute(clockAt(K, K + MATCH_REAL_MS + 1))).toBe(90);
  });

  it('realTimeOfMatchSecond is the inverse of the clock, across half-time', () => {
    for (const second of [0, 60, 1500, 2699, 2700, 2760, 5340]) {
      const real = realTimeOfMatchSecond(K, second);
      expect(clockAt(K, real + 1).elapsedSeconds).toBeGreaterThanOrEqual(second);
      if (second !== 2700) expect(clockAt(K, real - 1).elapsedSeconds).toBeLessThan(Math.max(second, 1));
    }
  });
});
