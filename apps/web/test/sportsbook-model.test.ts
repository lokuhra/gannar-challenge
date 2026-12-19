import { describe, expect, it } from 'vitest';
import type { DemoMatch } from 'contracts';
import {
  cardMarkets,
  columnOptions,
  defaultColumns,
  defaultSection,
  featuredMatches,
  lineOf,
  marketOf,
  sortFavorites,
  cycleIndex,
  formatDay,
  formatKickoff,
  groupByLeague,
  groupByTime,
  sectionCounts,
  sectionOf,
  selectionColumns,
} from '../features/sportsbook/model';

/** A Dec 2026 instant given in America/Bogota time (UTC-5, no daylight saving): the UI default zone. */
const bogota = (day: number, hour: number, minute: number): Date =>
  new Date(Date.UTC(2026, 11, day, hour + 5, minute));
const NOW = bogota(18, 12, 0); // noon in Bogota, 18 Dec 2026

function match(id: string, startsAt: Date, patch: Partial<DemoMatch> = {}): DemoMatch {
  return {
    matchId: id,
    homeTeam: `Home ${id}`,
    awayTeam: `Away ${id}`,
    startsAt: startsAt.toISOString(),
    isLive: false,
    phase: 'PRE',
    asOf: startsAt.toISOString(),
    markets: [],
    ...patch,
  };
}
const market = (key: string, count: number): DemoMatch['markets'][number] => ({
  market: key,
  isLive: false,
  isSuspended: false,
  selections: Array.from({ length: count }, (_, i) => ({
    selectionId: `s${String(i)}`,
    label: `l${String(i)}`,
    odds: '2.00',
  })),
});

describe('selectionColumns: a market renders in 2 or 3 columns by its selection count', () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 2],
    [5, 3],
    [6, 3],
    [8, 2],
  ])('%i selections -> %i columns', (count, columns) => {
    expect(selectionColumns(count)).toBe(columns);
  });
});

describe('cycleIndex: the card arrows wrap around', () => {
  it('goes forward and back with wrap', () => {
    expect(cycleIndex(0, 1, 3)).toBe(1);
    expect(cycleIndex(2, 1, 3)).toBe(0);
    expect(cycleIndex(0, -1, 3)).toBe(2);
  });
  it('stays at 0 when there is nothing to cycle', () => {
    expect(cycleIndex(0, 1, 0)).toBe(0);
    expect(cycleIndex(0, -1, 1)).toBe(0);
  });
});

describe('cardMarkets: the card shows only markets that fit three odds buttons', () => {
  it('keeps order and drops markets with fewer than 2 or more than 3 selections', () => {
    const m = match('A', NOW, {
      markets: [
        market('match_winner', 3),
        market('correct_score', 12),
        market('total_goals', 2),
        market('x', 1),
      ],
    });
    expect(cardMarkets(m).map((item) => item.market)).toEqual(['match_winner', 'total_goals']);
  });
});

describe('sectionOf and sectionCounts: Live / Today / Tomorrow / Upcoming', () => {
  const later = bogota(18, 21, 0);
  const tomorrow = bogota(19, 9, 0);
  const next = bogota(22, 9, 0);
  it('puts a live match in live whatever its date', () => {
    expect(sectionOf(match('L', later, { isLive: true }), NOW)).toBe('live');
  });
  it('splits non-live matches by local calendar day', () => {
    expect(sectionOf(match('T', later), NOW)).toBe('today');
    expect(sectionOf(match('M', tomorrow), NOW)).toBe('tomorrow');
    expect(sectionOf(match('U', next), NOW)).toBe('upcoming');
  });
  it('counts every match exactly once', () => {
    const matches = [
      match('L', later, { isLive: true }),
      match('T', later),
      match('T2', later),
      match('M', tomorrow),
      match('U', next),
    ];
    expect(sectionCounts(matches, NOW)).toEqual({ live: 1, today: 2, tomorrow: 1, upcoming: 1 });
  });
});

describe('defaultSection: where the list opens (D936)', () => {
  const all = ['live', 'today', 'tomorrow', 'upcoming'] as const;
  const counts = (
    live: number,
    today: number,
    tomorrow: number,
    upcoming: number,
  ): Record<'live' | 'today' | 'tomorrow' | 'upcoming', number> => ({
    live,
    today,
    tomorrow,
    upcoming,
  });
  it('opens on Live when it has at least 3 cards', () => {
    expect(defaultSection(all, counts(3, 5, 5, 5))).toBe('live');
  });
  it('opens on the first non-empty upcoming section when Live is thin', () => {
    expect(defaultSection(all, counts(1, 0, 23, 4))).toBe('tomorrow');
    expect(defaultSection(all, counts(2, 6, 23, 4))).toBe('today');
  });
  it('keeps Live when nothing else has cards, and on the Live-only page', () => {
    expect(defaultSection(all, counts(1, 0, 0, 0))).toBe('live');
    expect(defaultSection(['live'], counts(1, 9, 9, 9))).toBe('live');
  });
  it('falls back to the first visible section when everything is empty', () => {
    expect(defaultSection(['today', 'tomorrow'], counts(0, 0, 0, 0))).toBe('today');
  });
});

describe('grouping', () => {
  const a = match('A', bogota(18, 20, 0), { competition: 'Serie A' });
  const b = match('B', bogota(18, 14, 0), { competition: 'Serie A' });
  const c = match('C', bogota(19, 9, 0), { competition: 'Liga' });
  const d = match('D', bogota(19, 10, 0));
  it('by league: groups in first-seen order, matches by kickoff, no league goes last', () => {
    const groups = groupByLeague([a, c, b, d]);
    expect(groups.map((g) => g.league)).toEqual(['Serie A', 'Liga', '']);
    expect(groups[0]?.matches.map((m) => m.matchId)).toEqual(['B', 'A']);
  });
  it('by time: one group per local day, earliest first', () => {
    const groups = groupByTime([c, a, d, b]);
    expect(groups.map((g) => g.day)).toEqual(['2026-12-18', '2026-12-19']);
    expect(groups[0]?.matches.map((m) => m.matchId)).toEqual(['B', 'A']);
    expect(groups[1]?.matches.map((m) => m.matchId)).toEqual(['C', 'D']);
  });
});

describe('kickoff formatting follows the reference card: 18/12 · 14:30', () => {
  const at = bogota(8, 4, 5).toISOString();
  it('pads day, month, hour and minute in local time', () => {
    expect(formatKickoff(at)).toBe('08/12 · 04:05');
  });
  it('formats a day key for the by-time headers', () => {
    expect(formatDay('2026-12-08', 'en')).toMatch(/8/);
  });
});

const winner = market('match_winner', 3);
const goals = market('total_goals', 2);
const goals25: DemoMatch['markets'][number] = {
  ...market('total_goals_2_5', 2),
  group: 'total_goals',
  line: '2.5',
};
const score = market('correct_score', 6);

describe('list page model: featured and columns (T48b)', () => {
  it('featuredMatches: upcoming first by kickoff, then live, at most ten', () => {
    const list = [
      match('late', new Date(2026, 11, 19, 20)),
      match('live', new Date(2026, 11, 18, 11), { isLive: true }),
      match('early', new Date(2026, 11, 18, 18)),
      ...Array.from({ length: 12 }, (_, i) => match(`x${String(i)}`, new Date(2026, 11, 25 + i))),
    ];
    const featured = featuredMatches(list);
    expect(featured).toHaveLength(10);
    expect(featured.slice(0, 2).map((m) => m.matchId)).toEqual(['early', 'late']);
    expect(featured.map((m) => m.matchId)).not.toContain('live');
    expect(featuredMatches([list[1] as DemoMatch]).map((m) => m.matchId)).toEqual(['live']);
  });

  it('featuredMatches: a match at full time is never featured (T111)', () => {
    const finished = match('finished', new Date(2026, 11, 18, 9), { phase: 'FT' });
    const next = match('next', new Date(2026, 11, 18, 18));
    expect(featuredMatches([finished, next]).map((m) => m.matchId)).toEqual(['next']);
    expect(featuredMatches([{ ...finished, isLive: true }])).toEqual([]);
  });

  it('columnOptions: the markets that fit a row (2 or 3 buttons), once each, in catalogue order', () => {
    const a = match('a', NOW, { markets: [winner, goals, score] });
    const b = match('b', NOW, { markets: [goals, winner, goals25] });
    expect(columnOptions([a, b]).map((o) => o.market)).toEqual([
      'match_winner',
      'total_goals',
      'total_goals_2_5',
    ]);
  });

  it('defaultColumns: 1x2 and total goals 2.5, falling back to the plain total and then to what exists', () => {
    const options = (...markets: DemoMatch['markets']): ReturnType<typeof columnOptions> =>
      columnOptions([match('a', NOW, { markets })]);
    expect(defaultColumns(options(winner, goals25, goals))).toEqual([
      'match_winner',
      'total_goals_2_5',
    ]);
    expect(defaultColumns(options(winner, goals))).toEqual(['match_winner', 'total_goals']);
    expect(defaultColumns(options(goals))).toEqual(['total_goals', 'total_goals']);
    expect(defaultColumns([])).toEqual(['', '']);
  });
});

describe('list page model: lookups and favorites (T48b)', () => {
  it('marketOf finds a market by id or returns undefined', () => {
    const m = match('a', NOW, { markets: [winner] });
    expect(marketOf(m, 'match_winner')).toBe(winner);
    expect(marketOf(m, 'nope')).toBeUndefined();
  });

  it('lineOf: the market line, or 2.5 for the plain total goals market the API prices at 2.5', () => {
    expect(lineOf(goals25)).toBe('2.5');
    expect(lineOf(goals)).toBe('2.5');
    expect(lineOf(winner)).toBeUndefined();
  });

  it('sortFavorites puts starred items first and keeps the rest in order', () => {
    expect(sortFavorites(['a', 'b', 'c', 'd'], new Set(['c', 'b']), (x) => x)).toEqual([
      'b',
      'c',
      'a',
      'd',
    ]);
  });
});
