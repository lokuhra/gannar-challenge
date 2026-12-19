import {
  DemoMatchSchema,
  type DemoMatch,
  MARKET_DEFS,
  instanceOf,
  parseOdds,
  settleMarket,
} from 'contracts';
import { describe, expect, it } from 'vitest';
import {
  decideResults,
  drawFacts,
  generateCatalogue,
  generateMatch,
  modelProbabilities,
} from '../../src/demo/match-generator';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const SAMPLES = 4000;

/** A pre-match offers every market; a live match only the ones still open, in catalogue order. */
function expectOfferedMarkets(match: DemoMatch): void {
  const all = MARKET_DEFS.map((d) => d.id);
  const offered = match.markets.map((m) => m.market);
  expect(offered).toEqual(match.isLive ? all.filter((id) => offered.includes(id)) : all);
}

describe('T47 match catalogue', () => {
  const catalogue = generateCatalogue(NOW);

  it('lists several valid matches across leagues, live and upcoming, each with a flag country', () => {
    expect(catalogue.length).toBeGreaterThanOrEqual(20);
    expect(new Set(catalogue.map((m) => m.matchId)).size).toBe(catalogue.length);
    for (const match of catalogue) {
      DemoMatchSchema.parse(match);
      if (!match.competition?.startsWith('CONMEBOL'))
        expect(match.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(match.competition).toBeTruthy();
    }
    expect(new Set(catalogue.map((m) => m.competition)).size).toBeGreaterThanOrEqual(5);
    expect(catalogue.some((m) => m.isLive)).toBe(true);
    expect(catalogue.some((m) => !m.isLive)).toBe(true);
  });

  it('is the same list for the same clock, and each entry equals GET match of its id', () => {
    expect(generateCatalogue(NOW)).toEqual(catalogue);
    for (const match of catalogue) expect(generateMatch(match.matchId, NOW)).toEqual(match);
  });

  it('spreads upcoming kickoffs over more than an hour', () => {
    const kickoffs = catalogue.filter((m) => m.phase === 'PRE').map((m) => Date.parse(m.startsAt));
    expect(Math.max(...kickoffs) - Math.min(...kickoffs)).toBeGreaterThan(3_600_000);
  });
});

describe('T47 Colombian catalogue and live state', () => {
  const catalogue = generateCatalogue(NOW, 'secret-1');

  it('leads with Colombian football and CONMEBOL, plus European leagues', () => {
    const leagues = new Set(catalogue.map((m) => m.competition));
    expect(leagues).toContain('Liga BetPlay DIMAYOR');
    expect(catalogue.filter((m) => m.countryCode === 'CO').length).toBeGreaterThanOrEqual(2);
    const conmebol = catalogue.filter((m) => m.competition?.startsWith('CONMEBOL'));
    expect(conmebol.length).toBeGreaterThanOrEqual(1);
    for (const match of conmebol) expect(match.countryCode).toBeUndefined();
    expect(
      [...leagues].some((l) => ['Premier League', 'LaLiga', 'Serie A'].includes(l ?? '')),
    ).toBe(true);
  });

  it('kicks off a match every 3 minutes, within the next 72 minutes, never in the past', () => {
    const ahead = catalogue.filter((m) => m.phase === 'PRE');
    expect(ahead.length).toBeGreaterThanOrEqual(20);
    const kickoffs = ahead.map((m) => new Date(m.startsAt).getTime());
    expect(new Set(kickoffs).size).toBe(kickoffs.length);
    for (const at of kickoffs) {
      expect(at).toBeGreaterThan(NOW.getTime());
      expect(at - NOW.getTime()).toBeLessThanOrEqual(72 * 60_000);
      expect(at % (3 * 60_000)).toBe(0);
    }
  });

  it('shows the clock, the score and the events so far on matches that kicked off, never past the minute', () => {
    const started = catalogue.filter((m) => m.phase !== 'PRE');
    expect(started.length).toBeGreaterThan(0);
    for (const match of catalogue) {
      if (match.phase === 'PRE') {
        expect(match.live).toBeUndefined();
        continue;
      }
      const facts = drawFacts(match.matchId, 'secret-1', instanceOf(match.matchId, NOW));
      const live = match.live;
      const minute = live?.minute ?? 0;
      const sofar = facts.goals.filter((g) => g.minute <= minute);
      expect(live?.homeScore).toBe(sofar.filter((g) => g.team === 'home').length);
      expect(live?.awayScore).toBe(sofar.filter((g) => g.team === 'away').length);
      expect(live?.events.length).toBeGreaterThanOrEqual(sofar.length);
      for (const event of live?.events ?? []) expect(event.minute).toBeLessThanOrEqual(minute);
    }
  });
});

describe('T47 live markets', () => {
  const catalogue = generateCatalogue(NOW, 'secret-1');

  it('suspends the live markets the elapsed play already decided and reprices the rest', () => {
    for (const match of catalogue.filter((m) => m.isLive)) {
      const minute = match.live?.minute ?? 0;
      const ids = match.markets.map((m) => m.market);
      for (const m of match.markets) expect(m.selections.length).toBeGreaterThanOrEqual(2);
      for (const [from, to] of [
        [0, 15],
        [15, 30],
        [30, 45],
        [45, 60],
        [60, 75],
      ] as const) {
        if (to <= minute)
          expect(ids).not.toContain(`interval_result_${String(from)}_${String(to)}`);
      }
      if ((match.live?.homeScore ?? 0) + (match.live?.awayScore ?? 0) > 0) {
        expect(ids).not.toContain('first_goal');
        expect(ids).not.toContain('total_goals_0_5');
      }
    }
  });
});

describe('T47 markets of a match', () => {
  it('offers every market of the catalogue with group, line, valid odds and unique selection ids', () => {
    for (const seed of ['M-1', 'M-2', 'LM-05']) {
      const match = generateMatch(seed, NOW);
      expectOfferedMarkets(match);
      for (const market of match.markets) {
        const def = MARKET_DEFS.find((d) => d.id === market.market);
        expect(market.group).toBe(def?.group);
        expect(market.line).toBe(def?.line);
        expect(market.selections.map((s) => s.label)).toEqual(def?.selections);
        for (const s of market.selections) {
          expect(Number(parseOdds(s.odds))).toBeGreaterThanOrEqual(101);
        }
      }
    }
  });

  it('prices probabilities that add up to 1 (2 for double chance) in every market', () => {
    for (const seed of ['M-1', 'M-2', 'M-3', 'LM-05']) {
      const probabilities = modelProbabilities(seed);
      for (const def of MARKET_DEFS) {
        const sum = (probabilities[def.id] ?? []).reduce((a, b) => a + b, 0);
        expect(sum, `${seed} ${def.id}`).toBeCloseTo(def.group === 'double_chance' ? 2 : 1, 3);
      }
    }
  });

  it('applies a bookmaker margin to line markets (implied probabilities above 1)', () => {
    const match = generateMatch('M-2', NOW);
    const market = match.markets.find((m) => m.market === 'total_goals_2_5');
    const implied = (market?.selections ?? []).reduce(
      (sum, s) => sum + 100 / Number(parseOdds(s.odds)),
      0,
    );
    expect(implied).toBeGreaterThan(1);
  });
});

describe('T47 timeline drawn from the model the odds come from', () => {
  it('is deterministic per id and secret, sorted, within minutes 1..90', () => {
    expect(drawFacts('M-1', 's1')).toEqual(drawFacts('M-1', 's1'));
    expect(drawFacts('M-1', 's1')).not.toEqual(drawFacts('M-1', 's2'));
    for (const stream of ['goals', 'corners', 'cards'] as const) {
      const minutes = drawFacts('M-1', 's1')[stream].map((e) => e.minute);
      expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
      for (const minute of minutes) {
        expect(minute).toBeGreaterThanOrEqual(1);
        expect(minute).toBeLessThanOrEqual(90);
      }
    }
  });

  it('settles every market of every drawn match with the shared functions', () => {
    for (let n = 0; n < 40; n += 1) {
      const id = `M-draw-${String(n)}`;
      const facts = drawFacts(id, 'secret-x');
      const results = decideResults(id, 'secret-x');
      for (const def of MARKET_DEFS) {
        const winning = results.outcomes
          .filter((o) => o.market === def.id && o.isWinning)
          .map((o) => o.selectionId);
        expect(winning, def.id).toEqual(settleMarket(def.id, facts).map((l) => `${def.id}.${l}`));
      }
    }
  });

  it.each(['M-2', 'LM-05'])(
    'the odds are the frequencies of the drawn matches in every market (%s)',
    (matchId) => {
      const probabilities = modelProbabilities(matchId);
      const wins = new Map<string, number>();
      for (let n = 0; n < SAMPLES; n += 1) {
        const facts = drawFacts(matchId, `sample-${String(n)}`);
        for (const def of MARKET_DEFS) {
          for (const label of settleMarket(def.id, facts)) {
            wins.set(`${def.id}|${label}`, (wins.get(`${def.id}|${label}`) ?? 0) + 1);
          }
        }
      }
      for (const def of MARKET_DEFS) {
        for (const [index, label] of def.selections.entries()) {
          const frequency = (wins.get(`${def.id}|${label}`) ?? 0) / SAMPLES;
          expect(frequency, `${matchId} ${def.id} ${label}`).toBeCloseTo(
            probabilities[def.id]?.[index] ?? -1,
            1,
          );
          expect(Math.abs(frequency - (probabilities[def.id]?.[index] ?? -1))).toBeLessThan(0.035);
        }
      }
    },
  );
});
