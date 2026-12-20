import { describe, expect, it } from 'vitest';
import {
  SCENARIOS,
  containerUrl,
  describeTarget,
  effectiveRate,
  failedThresholds,
  parseArgs,
  parseContainers,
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
    target: describeTarget('http://127.0.0.1:8080', []),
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

describe('what the run really used (T130)', () => {
  // `docker ps` as CONTAINER_FORMAT prints it: ports | compose project | compose service.
  const stack = parseContainers(
    [
      '127.0.0.1:8080->8080/tcp|gannar-stack|caddy',
      '127.0.0.1:3001->3000/tcp|gannar-stack|api-1',
      '127.0.0.1:3002->3000/tcp|gannar-stack|api-2',
      '127.0.0.1:3003->3000/tcp|gannar-stack|api-3',
      '127.0.0.1:5441->5432/tcp|gannar-stack|postgres',
      '||',
    ].join('\n'),
  );

  function note(apiUrl: string, containers = stack): string {
    return renderMarkdown({
      scenario: 'reserve-1000rps',
      commit: 'abc1234',
      startedAt: '2026-12-18T10:00:00.000Z',
      params: { rate: 1000, duration: '5m', apiUrl },
      target: describeTarget(apiUrl, containers),
      summary,
      reconciliation: null,
    });
  }

  function line(text: string, label: string): string {
    return text.split('\n').find((l) => l.startsWith(label)) ?? '';
  }

  it('names the multi-replica stack behind the load balancer', () => {
    const text = note('http://127.0.0.1:8080');
    expect(line(text, '- Ran against:')).toContain('multi-replica stack');
    expect(line(text, '- Ran against:')).toContain('3 API replicas');
    expect(line(text, '**Does not prove:**')).not.toContain('multi-replica');
    expect(line(text, '**Does not prove:**')).toContain('chaos');
  });

  it('says when one replica was hit directly, without the load balancer', () => {
    const text = note('http://localhost:3002');
    expect(line(text, '- Ran against:')).toContain('api-2');
    expect(line(text, '- Ran against:')).toContain('no load balancer');
    expect(line(text, '**Does not prove:**')).toContain('multi-replica');
  });

  it('claims nothing about a local service no container publishes', () => {
    const text = note('http://127.0.0.1:3000', []);
    expect(line(text, '- Ran against:')).toContain('not identified');
    expect(line(text, '**Does not prove:**')).toContain('multi-replica');
  });

  it('claims nothing about what runs behind a remote URL', () => {
    const text = note('https://api.example.com');
    expect(line(text, '- Ran against:')).toContain('remote');
    expect(line(text, '**Does not prove:**')).not.toContain('from a remote client');
  });
});
