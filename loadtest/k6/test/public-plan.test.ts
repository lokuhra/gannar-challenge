import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LOGINS_PER_MINUTE_PER_REPLICA,
  MAX_LIMIT_SHARE,
  REQUESTS_PER_MINUTE_PER_REPLICA,
  accountFor,
  betBody,
  chooseBet,
  classify,
  maxRatePerMinute,
  parsePublicArgs,
  publicPlan,
  type MatchView,
} from '../src/public-plan.ts';

const market = (
  name: string,
  isSuspended: boolean,
  odds = '1.90',
): MatchView['markets'][number] => ({
  market: name,
  isSuspended,
  selections: [{ selectionId: `${name}-home`, odds }],
});
const match = (
  matchId: string,
  phase: string,
  markets = [market('Match winner', false)],
): MatchView => ({
  matchId,
  phase,
  startsAt: '2026-12-19T20:00:00.000Z',
  isLive: phase === '1H' || phase === '2H' || phase === 'HT',
  markets,
});

describe('the limits the plan assumes', () => {
  it('are the ones apps/web enforces', () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, '../../../apps/web/lib/player/limits.ts'),
      'utf8',
    );
    expect(source).toContain(`REQUESTS_PER_MINUTE = ${String(REQUESTS_PER_MINUTE_PER_REPLICA)};`);
    expect(source).toContain(`LOGINS_PER_MINUTE = ${String(LOGINS_PER_MINUTE_PER_REPLICA)};`);
  });
});

describe('publicPlan', () => {
  it('keeps the default rate at half of the per-replica limit, sign-ins included', () => {
    const plan = publicPlan(60, 180);
    expect(plan.requestsPerSecond).toBe(5);
    expect(plan.peakPerReplicaPerMinute).toBe(160);
    expect(plan.limitShare).toBeLessThan(0.55);
    expect(plan.iterations).toBe(181);
  });

  it('cannot reach 60 requests per second: one address gets 600 a minute over two replicas', () => {
    expect(publicPlan(720, 60).limitShare).toBeGreaterThan(1);
    expect((maxRatePerMinute() * 5) / 60).toBeLessThan(10);
  });

  it('the ceiling stays under the share and one more iteration per minute would cross it', () => {
    const top = maxRatePerMinute();
    expect(publicPlan(top, 60).limitShare).toBeLessThanOrEqual(MAX_LIMIT_SHARE);
    expect(publicPlan(top + 1, 60).limitShare).toBeGreaterThan(MAX_LIMIT_SHARE);
  });
});

describe('parsePublicArgs', () => {
  it('defaults to 60 iterations a minute for 3 minutes', () => {
    expect(parsePublicArgs(['--url', 'https://gannar.sealwise.org/'])).toEqual({
      url: 'https://gannar.sealwise.org',
      ratePerMinute: 60,
      duration: '3m',
    });
  });

  it.each([
    [[]],
    [['--url', 'http://gannar.sealwise.org']],
    [['--url', 'https://gannar.sealwise.org', '--rate', '0']],
    [['--url', 'https://gannar.sealwise.org', '--rate', '600']],
    [['--url', 'https://gannar.sealwise.org', '--duration', 'soon']],
    [['--url', 'https://gannar.sealwise.org', '--speed', '3']],
  ])('refuses %j', (argv) => {
    expect(() => parsePublicArgs(argv)).toThrow();
  });
});

describe('accountFor', () => {
  it('spreads the virtual users over player1..player5', () => {
    expect([1, 2, 3, 4, 5, 6, 10].map(accountFor)).toEqual([
      'player1',
      'player2',
      'player3',
      'player4',
      'player5',
      'player1',
      'player5',
    ]);
  });
});

describe('classify', () => {
  it('counts 429 apart and every other non-200 as an error', () => {
    expect(classify(200)).toBe('ok');
    expect(classify(429)).toBe('rate_limited');
    for (const status of [0, 400, 401, 403, 404, 500, 502, 503])
      expect(classify(status)).toBe('error');
  });
});

describe('chooseBet', () => {
  it('takes only upcoming matches with an open market', () => {
    const matches = [
      match('LM-01', '1H'),
      match('LM-02', 'PRE', [market('Match winner', true)]),
      match('LM-03', 'PRE', [
        market('Match winner', true),
        market('Both teams score', false, '2.10'),
      ]),
    ];
    expect(chooseBet(matches, 0)).toEqual({
      matchId: 'LM-03',
      market: 'Both teams score',
      selectionId: 'Both teams score-home',
      odds: '2.10',
      startsAt: '2026-12-19T20:00:00.000Z',
    });
  });

  it('spreads over the upcoming matches by seed and wraps', () => {
    const matches = [match('LM-10', 'PRE'), match('LM-11', 'FT'), match('LM-12', 'PRE')];
    expect(chooseBet(matches, 0)?.matchId).toBe('LM-10');
    expect(chooseBet(matches, 1)?.matchId).toBe('LM-12');
    expect(chooseBet(matches, 2)?.matchId).toBe('LM-10');
  });

  it('is null when nothing is bettable', () => {
    expect(chooseBet([], 0)).toBeNull();
    expect(chooseBet([match('LM-01', 'FT')], 0)).toBeNull();
  });
});

describe('betBody', () => {
  it('carries the key, the match, one pick and the odds and kickoff the player saw', () => {
    const startsAt = '2026-12-19T20:00:00.000Z';
    const pick = { market: 'Match winner', selectionId: 'home', odds: '1.90', startsAt };
    expect(betBody('0123456789abcdef-1', { matchId: 'LM-03', ...pick })).toEqual({
      key: '0123456789abcdef-1',
      matchId: 'LM-03',
      stake: '1.00',
      picks: [pick],
    });
  });
});
