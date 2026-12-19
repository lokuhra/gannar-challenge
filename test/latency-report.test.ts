import { describe, expect, it } from 'vitest';
import { parseServerTiming, percentile, report, type Sample } from '../scripts/latency-report.ts';

const sample = (route: string, ms: number, extra: Partial<Sample> = {}): Sample => ({
  route,
  at: '2026-12-18T00:00:00.000Z',
  status: 200,
  ms,
  ttfbMs: ms,
  isNewConnection: false,
  connectMs: 0,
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
});

describe('public latency report: connection time (T75)', () => {
  it('reports the time to connect apart from the wait for the first byte', () => {
    const fresh = (connectMs: number, ttfbMs: number): Sample =>
      sample('wallet', connectMs + 20, { isNewConnection: true, connectMs, ttfbMs });
    const samples = [
      ...many('wallet', 30, 50),
      fresh(280, 300),
      fresh(250, 270),
      ...many('bet', 40, 5),
    ];
    const text = report(samples).lines.join('\n');
    expect(text).toContain(
      '| route | new conn. | connect p50 ms | connect p99 ms | ttfb p99 ms, connect excluded |',
    );
    expect(text).toContain('| wallet | 2 | 250 | 280 | 20 |');
    expect(text).not.toContain('| bet | 0 |');
  });

  it('shows the connect time of a slow request and keeps the verdict on the full time', () => {
    const slow = sample('wallet', 340, { isNewConnection: true, connectMs: 300, ttfbMs: 340 });
    const text = report([...many('bet', 50, 3), slow]).lines.join('\n');
    expect(text).toContain('(ttfb 340, connect 300, new connection');
    expect(report([...many('bet', 50, 3), ...many('settle', 50, 3), slow]).isWithinBudget).toBe(
      false,
    );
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
      '2026-12-18T16:00:01.000Z settle 200 846 ms (ttfb 840, connect 0, new connection, ray abc123-BOG)',
    );
    expect(text).not.toContain(' bet 200 50 ms');
  });
});

describe('public latency report: verdict per route and client path (T81)', () => {
  it('lists bet and settle apart in the verdict, with n and p99 of each', () => {
    const text = report([
      ...many('bet', 120, 200),
      ...many('settle', 80, 50),
      ...many('wallet', 90, 10),
    ]).lines.join('\n');
    expect(text).toContain('CA-5 bet: n=200, p99 120 ms');
    expect(text).toContain('CA-5 settle: n=50, p99 80 ms');
  });

  it('says a route with no samples was not measured, with n=0', () => {
    const text = report([...many('bet', 10, 5), ...many('wallet', 10, 5)]).lines.join('\n');
    expect(text).toContain('CA-5 settle: n=0, not measured');
  });

  it('shows the p99 of probe-edge as the client path, without subtracting it', () => {
    const samples = [
      ...['bet', 'settle', 'wallet'].flatMap((route) => many(route, 290, 100)),
      ...many('probe-edge', 40, 100),
    ];
    const result = report(samples);
    expect(result.lines.join('\n')).toContain('client path (probe-edge, n=100): p99 40 ms');
    expect(result.isWithinBudget).toBe(true);
  });

  it('states there is no client-path baseline when probe-edge did not run', () => {
    expect(report(many('bet', 10, 5)).lines.join('\n')).toContain(
      'client path (probe-edge): not measured',
    );
  });
});
