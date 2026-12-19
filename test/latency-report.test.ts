import { describe, expect, it } from 'vitest';
import { parseServerTiming, percentile, report, type Sample } from '../scripts/latency-report.ts';

const sample = (route: string, ms: number, extra: Partial<Sample> = {}): Sample => ({
  route,
  at: '2026-12-18T00:00:00.000Z',
  status: 200,
  ms,
  ttfbMs: ms,
  isNewConnection: false,
  ray: '',
  serverTiming: '',
  ...extra,
});

const many = (route: string, ms: number, count: number): Sample[] =>
  Array.from({ length: count }, () => sample(route, ms));

describe('public latency report (T59, CA-5)', () => {
  it('takes the nearest-rank percentile', () => {
    const sorted = Array.from({ length: 200 }, (_, index) => index + 1);
    expect(percentile(sorted, 50)).toBe(100);
    expect(percentile(sorted, 99)).toBe(198);
    expect(percentile([], 99)).toBe(0);
  });

  it('reads the durations of a Server-Timing header', () => {
    expect(parseServerTiming('cfL4;desc="?rtt=1", cfOrigin;dur=12.5,cfEdge;dur=3')).toEqual({
      cfOrigin: 12.5,
      cfEdge: 3,
    });
    expect(parseServerTiming('')).toEqual({});
  });

  it('passes when bet, settle and wallet have p99 under 300 ms', () => {
    const samples = ['bet', 'settle', 'wallet'].flatMap((route) => many(route, 100, 200));
    const result = report(samples);
    expect(result.isWithinBudget).toBe(true);
    expect(result.lines.join('\n')).toContain('| bet | 200 | 100 | 100 | 100 | 100 | 0 | 0 |');
  });

  it('fails when a money route has p99 of 300 ms or more', () => {
    const samples = [
      ...many('bet', 100, 200),
      ...many('settle', 300, 5),
      ...many('wallet', 90, 200),
    ];
    expect(report(samples).isWithinBudget).toBe(false);
  });

  it('fails when a money route was never measured', () => {
    expect(report([...many('bet', 10, 5), ...many('wallet', 10, 5)]).isWithinBudget).toBe(false);
  });

  it('does not judge the network probes against the budget', () => {
    const samples = [
      ...['bet', 'settle', 'wallet'].flatMap((route) => many(route, 100, 100)),
      ...many('probe-edge', 900, 100),
    ];
    expect(report(samples).isWithinBudget).toBe(true);
  });

  it('lists every slow request with what is needed to find it in the server logs', () => {
    const slow = sample('settle', 846, {
      ttfbMs: 840,
      isNewConnection: true,
      ray: 'abc123-BOG',
      at: '2026-12-18T16:00:01.000Z',
    });
    const text = report([...many('bet', 50, 3), slow]).lines.join('\n');
    expect(text).toContain(
      '2026-12-18T16:00:01.000Z settle 200 846 ms (ttfb 840, new connection, ray abc123-BOG)',
    );
    expect(text).not.toContain(' bet 200 50 ms');
  });
});
