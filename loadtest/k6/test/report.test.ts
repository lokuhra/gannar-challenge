import { describe, expect, it } from 'vitest';
import {
  SCENARIOS,
  containerUrl,
  effectiveRate,
  failedThresholds,
  parseArgs,
  renderMarkdown,
  type RunReport,
  type ScenarioInfo,
} from '../src/report.ts';

const summary = {
  metrics: {
    server_errors: { values: { count: 0 }, thresholds: { 'count==0': { ok: true } } },
    'http_req_duration{endpoint:reserve}': {
      values: { 'p(99)': 412.5, med: 20 },
      thresholds: { 'p(99)<300': { ok: false } },
    },
    http_reqs: { values: { count: 1000, rate: 99.5 } },
  },
};

function scenario(name: string): ScenarioInfo {
  const found = SCENARIOS.find((s) => s.name === name);
  if (found === undefined) throw new Error(name);
  return found;
}

describe('parseArgs', () => {
  it('expands "all" into every scenario in order', () => {
    expect(parseArgs(['all']).scenarios).toEqual(SCENARIOS.map((s) => s.name));
  });

  it('accepts one scenario with a rate and a duration override', () => {
    expect(parseArgs(['retry-storm', '--rate', '20', '--duration', '30s'])).toEqual({
      scenarios: ['retry-storm'],
      rate: 20,
      duration: '30s',
    });
  });

  it('scales every default rate with --scale, whatever its unit', () => {
    expect(parseArgs(['all', '--scale', '0.1']).scale).toBe(0.1);
    expect(effectiveRate(scenario('settle-storm'), { scenarios: [], scale: 0.1 })).toBe(2000);
    expect(effectiveRate(scenario('reserve-1000rps'), { scenarios: [], rate: 300 })).toBe(300);
    expect(effectiveRate(scenario('reserve-1000rps'), { scenarios: [] })).toBe(1000);
  });

  it('rejects an unknown scenario and a bad duration', () => {
    expect(() => parseArgs(['nope'])).toThrow(/unknown scenario/);
    expect(() => parseArgs(['all', '--duration', 'soon'])).toThrow(/duration/);
  });
});

describe('containerUrl', () => {
  it('points loopback addresses at the Docker host', () => {
    expect(containerUrl('http://127.0.0.1:8080')).toBe('http://host.docker.internal:8080');
    expect(containerUrl('http://localhost:3000')).toBe('http://host.docker.internal:3000');
    expect(containerUrl('https://api.example.com')).toBe('https://api.example.com');
  });
});

describe('failedThresholds', () => {
  it('lists every crossed threshold with its metric', () => {
    expect(failedThresholds(summary)).toEqual([
      { metric: 'http_req_duration{endpoint:reserve}', expression: 'p(99)<300' },
    ]);
  });
});

describe('renderMarkdown', () => {
  const report: RunReport = {
    scenario: 'reserve-1000rps',
    commit: 'abc1234',
    startedAt: '2026-12-18T10:00:00.000Z',
    params: { rate: 100, duration: '30s', apiUrl: 'http://127.0.0.1:8080' },
    summary,
    reconciliation: {
      status: 'MISMATCH',
      walletsChecked: 5,
      mismatches: 1,
      negativeBalances: 0,
      exposureBreaches: 0,
    },
  };

  it('states the verdict, the failed threshold and the reconciliation result', () => {
    const text = renderMarkdown(report);
    expect(text).toContain('# k6 run: reserve-1000rps');
    expect(text).toContain('**FAIL**');
    expect(text).toContain('p(99)<300');
    expect(text).toContain('412.5');
    expect(text).toContain('MISMATCH');
  });

  it('says what the run does not prove', () => {
    expect(renderMarkdown(report)).toMatch(/does not prove/i);
  });
});
