import {
  CATALOGUE_IDS,
  DemoMatchResultsSchema,
  type DemoMatch,
  DemoMatchSchema,
  MARKET_DEFS,
  parseOdds,
} from 'contracts';
import { describe, expect, it } from 'vitest';
import { decideResults, generateMatch, newMatchId } from '../../src/demo/match-generator';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const SEEDS = Array.from({ length: 200 }, (_, index) => `M-seed-${String(index)}`);

/** Two-way and 1x2 markets whose odds are above the 1.01 floor (double chance sums to two). */
function carriesMargin(market: DemoMatch['markets'][number], odds: readonly number[]): boolean {
  const small = market.selections.length === 2 || market.market === 'match_winner';
  return small && market.group !== 'double_chance' && odds.every((value) => value > 1.01);
}

describe('T08 seeded match generator', () => {
  it('gives the same match for the same seed and different matches for different seeds', () => {
    expect(generateMatch('M-1', NOW)).toEqual(generateMatch('M-1', NOW));
    const teams = new Set(SEEDS.map((seed) => generateMatch(seed, NOW).homeTeam));
    expect(teams.size).toBeGreaterThan(5);
  });

  it('is a valid contract DemoMatch with distinct teams, for every seed', () => {
    for (const seed of SEEDS) {
      const match = DemoMatchSchema.parse(generateMatch(seed, NOW));
      expect(match.matchId).toBe(seed);
      expect(match.homeTeam).not.toBe('');
      expect(match.homeTeam).not.toBe(match.awayTeam);
    }
  });

  it('emits exactly the catalogue market and selection keys, in every match', () => {
    for (const seed of SEEDS) {
      const { markets } = generateMatch(seed, NOW);
      const ids = MARKET_DEFS.map((d) => d.id);
      const offered = markets.map((m) => m.market);
      // A live match suspends the markets already decided; a pre-match one offers them all.
      expect(offered).toEqual(
        generateMatch(seed, NOW).isLive ? ids.filter((id) => offered.includes(id)) : ids,
      );
      for (const market of markets) {
        const def = MARKET_DEFS.find((d) => d.id === market.market);
        expect(market.selections.map((s) => s.label)).toEqual(def?.selections);
        const ids = market.selections.map((s) => s.selectionId);
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });

  it('keeps every odd valid, at least 1.01, with a bookmaker margin on each market', () => {
    for (const seed of SEEDS) {
      for (const market of generateMatch(seed, NOW).markets) {
        const odds = market.selections.map((s) => Number(parseOdds(s.odds)) / 100);
        for (const value of odds) expect(value).toBeGreaterThanOrEqual(1.01);
        if (!carriesMargin(market, odds)) continue;
        const implied = odds.reduce((sum, value) => sum + 1 / value, 0);
        // Margin: the implied probabilities add up to more than 1.
        expect(implied, `${seed} ${market.market}`).toBeGreaterThan(1.0);
      }
    }
  });

  it('marks live matches with live markets and upcoming ones without', () => {
    const matches = [...CATALOGUE_IDS, ...SEEDS].map((seed) => generateMatch(seed, NOW));
    expect(matches.some((m) => m.isLive)).toBe(true);
    expect(matches.some((m) => !m.isLive)).toBe(true);
    for (const match of matches) {
      for (const market of match.markets) expect(market.isLive).toBe(match.isLive);
      const started = new Date(match.startsAt).getTime() <= NOW.getTime();
      // Started and not yet over is live; before kickoff and from full time it is not (T67).
      expect(started).toBe(match.phase !== 'PRE');
      expect(match.isLive).toBe(['1H', 'HT', '2H'].includes(match.phase));
    }
  });

  it('newMatchId gives valid, distinct ids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newMatchId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
});

describe('T08 match results (D904: one outcome per selection)', () => {
  it('is deterministic per match', () => {
    expect(decideResults('M-1')).toEqual(decideResults('M-1'));
  });

  it('returns one outcome per selection of every market, with market, selectionId and isWinning', () => {
    for (const seed of SEEDS) {
      const match = generateMatch(seed, NOW);
      const results = DemoMatchResultsSchema.parse(decideResults(seed));
      const offered = match.markets.flatMap((m) =>
        m.selections.map((s) => `${m.market}|${s.selectionId}`),
      );
      // Results cover every market of the catalogue, including the ones a live match suspended.
      const actual = results.outcomes.map((o) => `${o.market}|${String(o.selectionId)}`);
      expect(actual.filter((key) => offered.includes(key))).toEqual(offered);
    }
  });

  it('has exactly one winner in match_winner, total_goals, both_teams_to_score and double_chance has two', () => {
    for (const seed of SEEDS) {
      const results = decideResults(seed);
      const winners = (market: string): number =>
        results.outcomes.filter((o) => o.market === market && o.isWinning).length;
      expect(winners('match_winner')).toBe(1);
      expect(winners('total_goals_2_5')).toBe(1);
      expect(winners('both_teams_to_score')).toBe(1);
      expect(winners('double_chance')).toBe(2);
    }
  });

  it('is consistent across markets (same score drives them all)', () => {
    for (const seed of SEEDS) {
      const win = (market: string, selection: string): boolean =>
        decideResults(seed).outcomes.find(
          (o) => o.market === market && o.selectionId?.endsWith(selection) === true,
        )?.isWinning ?? false;
      const home = win('match_winner', 'home');
      const draw = win('match_winner', 'draw');
      const away = win('match_winner', 'away');
      expect(win('double_chance', 'home_or_draw')).toBe(home || draw);
      expect(win('double_chance', 'home_or_away')).toBe(home || away);
      expect(win('double_chance', 'draw_or_away')).toBe(draw || away);
    }
  });

  it('produces every kind of result across seeds', () => {
    const winnerOf = (seed: string): string | undefined =>
      decideResults(seed).outcomes.find((o) => o.market === 'match_winner' && o.isWinning)
        ?.selectionId;
    const kinds = new Set(SEEDS.map((seed) => winnerOf(seed)?.split('.').pop()));
    expect(kinds).toEqual(new Set(['home', 'draw', 'away']));
  });
});
