// T93: the reviewer traffic tool, run against a fake provider API that can misbehave.
import { afterEach, describe, expect, it } from 'vitest';
import { parseOptions } from '../scripts/review-traffic/options.ts';
import { runReview, SCENARIO_NAMES } from '../scripts/review-traffic/run.ts';
import type { ReviewOptions, ReviewReport } from '../scripts/review-traffic/types.ts';
import {
  FAKE_KEY,
  FAKE_OPERATOR,
  startFakeApi,
  type FakeApi,
  type Faults,
} from './review-traffic-fake.ts';

const TIMEOUT_MS = 30_000;
let api: FakeApi | undefined;
let lines: string[] = [];

afterEach(async () => {
  await api?.close();
  api = undefined;
  lines = [];
});

async function review(
  faults: Faults = {},
  overrides: Partial<ReviewOptions> = {},
): Promise<ReviewReport> {
  api = await startFakeApi(faults);
  return runReview({
    url: api.url,
    providerKey: FAKE_KEY,
    players: 3,
    rps: 100,
    seconds: 1,
    runId: 'rt-test',
    log: (line) => lines.push(line),
    sleep: () => Promise.resolve(),
    ...overrides,
  });
}

const statusOf = (report: ReviewReport, name: string): string | undefined =>
  report.scenarios.find((scenario) => scenario.name === name)?.status;

const failed = (report: ReviewReport): string[] =>
  report.scenarios.filter((scenario) => scenario.status === 'FAIL').map((s) => s.name);

describe('review traffic tool', () => {
  it(
    'passes every scenario against a correct API and exits 0',
    async () => {
      const report = await review({}, { operator: FAKE_OPERATOR });
      expect(failed(report)).toEqual([]);
      expect(report.scenarios.map((scenario) => scenario.name)).toEqual([...SCENARIO_NAMES]);
      expect(report.scenarios.every((scenario) => scenario.status === 'PASS')).toBe(true);
      expect(report.exitCode).toBe(0);
    },
    TIMEOUT_MS,
  );

  it('prints what was expected and what came back, and never the provider key', async () => {
    await review({}, { only: ['settle-won', 'input'] });
    const output = lines.join('\n');
    expect(output).toMatch(/PASS\s+settle-won/);
    expect(output).toContain('expected total 110.00 held 0.00');
    expect(output).toContain('got total 110.00 held 0.00');
    expect(output).not.toContain(FAKE_KEY);
    expect(api?.keysSeen.has(FAKE_KEY)).toBe(true);
  });

  it('runs only the scenarios asked for', async () => {
    const report = await review({}, { only: ['cancel', 'rules'] });
    expect(report.scenarios.map((scenario) => scenario.name)).toEqual(['cancel', 'rules']);
  });

  it('skips the reconciliation without operator credentials and still exits 0', async () => {
    const report = await review({}, { only: ['reconciliation'] });
    expect(statusOf(report, 'reconciliation')).toBe('SKIP');
    expect(report.exitCode).toBe(0);
  });
});

describe('review traffic tool against a faulty or busy API', () => {
  it.each<[string, Faults, string]>([
    ['a settle replay that pays twice', { doublePayOnReplay: true }, 'retries'],
    ['a reserve that overdraws the wallet', { overdraw: true }, 'burst'],
    ['a conflicting payload answered as a replay', { ignoreConflicts: true }, 'conflict'],
    ['a 500 in the mixed load', { failDebitEvery: 2 }, 'load'],
    ['a reconciliation mismatch', { mismatch: true }, 'reconciliation'],
  ])(
    'fails and exits 1 on %s',
    async (_what, faults, scenario) => {
      const report = await review(faults, { only: [scenario], operator: FAKE_OPERATOR });
      expect(statusOf(report, scenario)).toBe('FAIL');
      expect(report.exitCode).toBe(1);
    },
    TIMEOUT_MS,
  );

  it(
    'retries a 429 or a 503 with the same key, reports them, and finds no money error',
    async () => {
      const report = await review({ throttleEvery: 4 });
      expect(failed(report)).toEqual([]);
      expect(report.exitCode).toBe(0);
      expect(report.throttled).toBeGreaterThan(0);
      expect(lines.join('\n')).toMatch(/429\/503 answers: [1-9]/);
    },
    TIMEOUT_MS,
  );

  it('is inconclusive (exit 3), not a money error, when the API stays overloaded', async () => {
    const report = await review({ alwaysOverloaded: true }, { only: ['settle-won'] });
    expect(statusOf(report, 'settle-won')).toBe('INCONCLUSIVE');
    expect(report.exitCode).toBe(3);
  });
});

describe('review traffic options', () => {
  const env = { PROVIDER_KEY: FAKE_KEY };

  it('takes the key from the environment and defaults to a low load', () => {
    const options = parseOptions(['--url', 'https://host/'], env);
    expect(options).toMatchObject({
      url: 'https://host',
      providerKey: FAKE_KEY,
      players: 20,
      rps: 20,
      seconds: 60,
    });
  });

  it('caps the load', () => {
    const options = parseOptions(
      ['--url', 'https://host', '--rps', '5000', '--seconds', '9999', '--players', '9999'],
      env,
    );
    expect(options).toMatchObject({ rps: 100, seconds: 600, players: 200 });
  });

  it('refuses a key flag, a missing key, a missing url and an unknown scenario', () => {
    expect(() => parseOptions(['--url', 'https://host', '--key', 'x'], env)).toThrow(/--key/);
    expect(() => parseOptions(['--url', 'https://host'], {})).toThrow(/PROVIDER_KEY/);
    expect(() => parseOptions([], env)).toThrow(/--url/);
    expect(() => parseOptions(['--url', 'https://host', '--only', 'nope'], env)).toThrow(/nope/);
  });
});
