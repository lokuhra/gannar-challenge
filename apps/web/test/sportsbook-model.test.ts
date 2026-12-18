import { describe, expect, it } from 'vitest';
import type { DemoMatch } from 'contracts';
import {
  cardMarkets,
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
    markets: [],
    ...patch,
  };
}
const market = (key: string, count: number): DemoMatch['markets'][number] => ({
  market: key,
  isLive: false,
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
