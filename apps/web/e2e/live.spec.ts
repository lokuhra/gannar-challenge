import AxeBuilder from '@axe-core/playwright';
import type { DemoMatch } from 'contracts';
import { expect, open, test } from './support';

// T67 lane B: one match followed from kickoff to FT in the browser with a controlled clock. The API answers
// are the committed contract fixtures (lane A's shapes), served through the BFF route the page really calls.
const AS_OF = Date.parse('2026-12-18T20:10:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

const winner = (odds: string, isSuspended = false): DemoMatch['markets'] => [
  {
    market: 'match_winner',
    isLive: true,
    isSuspended,
    selections: [
      { selectionId: 'home', label: 'home', odds },
      { selectionId: 'draw', label: 'draw', odds: '3.60' },
      { selectionId: 'away', label: 'away', odds: '4.50' },
    ],
  },
];

function state(at: number, step: 'pre' | 'kickoff' | 'goal' | 'ht' | 'ft'): DemoMatch {
  const base = {
    matchId: 'LM-05',
    competition: 'Premier League',
    countryCode: 'GB',
    homeTeam: 'Lions',
    awayTeam: 'Tigers',
    startsAt: iso(AS_OF),
    asOf: iso(at),
  };
  const live = (extra: Partial<NonNullable<DemoMatch['live']>>): DemoMatch['live'] => ({
    minute: 10,
    homeScore: 0,
    awayScore: 0,
    elapsedSeconds: 600,
    running: true,
    events: [],
    ...extra,
  });
  switch (step) {
    case 'pre':
      return { ...base, isLive: false, phase: 'PRE', markets: [] };
    case 'kickoff':
      return { ...base, isLive: true, phase: '1H', live: live({}), markets: winner('1.80') };
    case 'goal':
      return {
        ...base,
        isLive: true,
        phase: '1H',
        markets: winner('1.80', true),
        live: live({
          homeScore: 1,
          events: [{ minute: 10, team: 'home', type: 'GOAL' }],
          suspension: { reason: 'GOAL', until: iso(at + 60_000) },
        }),
      };
    case 'ht':
      return {
        ...base,
        isLive: true,
        phase: 'HT',
        markets: winner('1.40'),
        live: live({ minute: 45, homeScore: 1, elapsedSeconds: 2700, running: false }),
      };
    case 'ft':
      return {
        ...base,
        isLive: false,
        phase: 'FT',
        markets: [],
        live: live({
          minute: 90,
          homeScore: 2,
          awayScore: 1,
          elapsedSeconds: 5400,
          running: false,
        }),
      };
  }
}

test('a match goes from kickoff to full time: clock, score, odds, lock, HT and FT', async ({
  app,
  t,
}) => {
  let step: Parameters<typeof state>[1] = 'kickoff';
  let at = AS_OF;
  await app.clock.install({ time: AS_OF });
  await app.route('**/api/demo/matches', (route) => route.fulfill({ json: [state(at, step)] }));
  await open(app, '/live');
  const row = app.getByRole('article', { name: /Lions/ });
  await expect(row.getByText(/1H \| 10:0\d/)).toBeVisible();

  // the clock ticks between polls: 3 real seconds are 10 match seconds
  await app.clock.runFor(3000);
  await expect(row.getByText(/1H \| 10:1\d/)).toBeVisible();

  // a goal: the score changes, the market is locked until the suspension ends
  step = 'goal';
  at = AS_OF + 4000;
  await app.clock.runFor(5000);
  await expect(row.getByRole('img', { name: /Lions 1, Tigers 0/ })).toBeVisible();
  await expect(
    row.getByRole('button', { name: new RegExp(t('sportsbook.marketLocked')) }).first(),
  ).toBeDisabled();

  // after the suspension the market is open again, at a new price, and HT shows "HT"
  step = 'ht';
  at = AS_OF + 70_000;
  await app.clock.runFor(70_000);
  await expect(row.getByText(t('sportsbook.halfTime'))).toBeVisible();
  await expect(row.getByRole('button', { name: /1\.40/ }).first()).toBeEnabled();

  // full time: the final score, no odds, still in the live list for its short window
  step = 'ft';
  at = AS_OF + 300_000;
  await app.clock.runFor(5000);
  await expect(row.getByText(t('sportsbook.fullTime'))).toBeVisible();
  await expect(row.getByRole('img', { name: /Lions 2, Tigers 1/ })).toBeVisible();
  await expect(row.getByText(t('sportsbook.matchFinished'))).toBeVisible();
  const results = await new AxeBuilder({ page: app })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});
