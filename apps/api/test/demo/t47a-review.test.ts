import {
  CATALOGUE_IDS,
  FIXTURE_CYCLE_MS,
  instanceOf,
  parseOdds,
  type DemoMatch,
  type Selection,
} from 'contracts';
import { describe, expect, it } from 'vitest';
import { DemoPriceGuard } from '../../src/demo/demo-price-guard';
import { drawFacts, generateMatch, modelProbabilities } from '../../src/demo/match-generator';
import { selection } from '../wallet/reserve-helpers';

// T47a: independent review of T47 (C2, H1, H2, M1, M2/M3, lows).
const SECRET = 'review-secret-0123456789abcdef0123';
const T0 = new Date('2026-12-18T20:00:00.000Z');

interface PickOf {
  market: string;
  selectionId: string;
  odds: string;
  isLive: boolean;
}
function pick(match: DemoMatch, market = 0, index = 0): PickOf {
  const m = match.markets[market];
  const s = m?.selections[index];
  if (!m || !s) throw new Error('no such pick');
  return { market: m.market, selectionId: s.selectionId, odds: s.odds, isLive: m.isLive };
}
const legOf = (eventId: string, p: PickOf): Selection =>
  selection(eventId, p.odds, { market: p.market, isLive: p.isLive, selectionId: p.selectionId });

describe('H1: the odds must be those of the chosen selection', () => {
  const guard = new DemoPriceGuard(() => T0, SECRET);
  const match = generateMatch('LM-02', T0, SECRET);

  it('accepts the odds of the named selection', () => {
    expect(guard.verdict([legOf(match.matchId, pick(match, 0, 0))])).toMatchObject({
      suspended: 0,
      changed: 0,
    });
  });

  it('rejects the odds of another selection of the same market, and a missing selectionId', () => {
    const market = match.markets.find((m) => new Set(m.selections.map((s) => s.odds)).size > 1);
    const first = market?.selections[0];
    const other = market?.selections.find((s) => s.odds !== first?.odds);
    if (!market || !first || !other) throw new Error('no market with different odds');
    const swapped = selection(match.matchId, other.odds, {
      market: market.market,
      isLive: market.isLive,
      selectionId: first.selectionId,
    });
    expect(guard.verdict([swapped]).changed).toBe(1);
    const bare = selection(match.matchId, first.odds, {
      market: market.market,
      isLive: market.isLive,
    });
    expect(guard.verdict([bare]).changed).toBe(1);
    const unknown = { ...swapped, selectionId: `${market.market}.nope` };
    expect(guard.verdict([unknown]).changed + guard.verdict([unknown]).suspended).toBeGreaterThan(
      0,
    );
  });
});

describe('H2 and M4: only ids the server knows are priced', () => {
  const guard = new DemoPriceGuard(() => T0, SECRET);

  it('refuses invented ids of the demo namespace in any case, without pricing them', () => {
    for (const id of ['LM-145', 'lm-05', 'LM-1', 'M-guard-1', 'm-0123456789ab', 'LM-05 ']) {
      const verdict = guard.verdict([
        selection(id, '2.00', { market: 'match_winner', selectionId: 'x' }),
      ]);
      expect(verdict.suspended, id).toBe(1);
    }
  });

  it('never simulates live play for an id that is not in the catalogue', () => {
    for (let n = 0; n < 60; n += 1) {
      const id = `M-${n.toString(16).padStart(12, '0')}`;
      expect(generateMatch(id, T0, SECRET).isLive, id).toBe(false);
    }
    expect(CATALOGUE_IDS.some((id) => generateMatch(id, T0, SECRET).isLive)).toBe(true);
  });
});

describe('M1: the live minute follows the wall clock', () => {
  // In the first half with at least 8 real minutes of it left, so +7 minutes stays in the half.
  const liveId =
    CATALOGUE_IDS.find((id) => {
      const match = generateMatch(id, T0, SECRET);
      return match.phase === '1H' && (match.live?.elapsedSeconds ?? 9999) < 1200;
    }) ?? 'LM-01';

  it('advances with the clock, restarts with a new instance, and a stale price is ODDS_CHANGED', () => {
    const a = generateMatch(liveId, T0, SECRET);
    const later = new Date(T0.getTime() + 7 * 60_000);
    const b = generateMatch(liveId, later, SECRET);
    const sameInstance = instanceOf(liveId, T0) === instanceOf(liveId, later);
    // 7 real minutes are 1400 match seconds on the accelerated clock (10/3).
    const advanced = (b.live?.elapsedSeconds ?? 0) - (a.live?.elapsedSeconds ?? 0);
    if (sameInstance) expect(Math.abs(advanced - 1400)).toBeLessThanOrEqual(1);
    const nextCycle = new Date(T0.getTime() + FIXTURE_CYCLE_MS);
    const next = generateMatch(liveId, nextCycle, SECRET);
    expect(instanceOf(liveId, nextCycle)).toBe(instanceOf(liveId, T0) + 1);
    expect(next.live?.minute).toBe(a.live?.minute);
    // A price copied at T0 is refused a few minutes later (the play moved on).
    const stale = a.markets
      .map((m) => ({ m, s: m.selections[0] }))
      .find(({ m, s }) => {
        const now = b.markets.find((x) => x.market === m.market)?.selections[0];
        return s !== undefined && now !== undefined && now.odds !== s.odds && sameInstance;
      });
    if (stale?.s) {
      const guard = new DemoPriceGuard(() => later, SECRET);
      const leg = selection(liveId, stale.s.odds, {
        market: stale.m.market,
        isLive: true,
        selectionId: stale.s.selectionId,
      });
      expect(guard.verdict([leg]).changed).toBe(1);
    }
  });
});

describe('M2/M3: tail selections are never priced for free', () => {
  it('never offers a selection that cannot happen, and keeps the margin on rare ones', () => {
    for (const id of CATALOGUE_IDS) {
      const match = generateMatch(id, T0, SECRET);
      const probabilities = modelProbabilities(id);
      for (const market of match.markets) {
        for (const s of market.selections) {
          expect(parseOdds(s.odds), `${id} ${s.selectionId}`).toBeLessThan(parseOdds('200.00'));
        }
      }
      for (const [market, ps] of Object.entries(probabilities)) {
        const offered = match.markets.find((m) => m.market === market);
        offered?.selections.forEach((s, index) => {
          const p = ps[index] ?? 0;
          // The price never pays more than the model's fair price.
          if (match.isLive || p > 0.9) return;
          expect(
            1 / (Number(parseOdds(s.odds)) / 100),
            `${id} ${s.selectionId}`,
          ).toBeGreaterThanOrEqual(Math.min(p, 1) * 0.999);
        });
      }
    }
  });
});

describe('low: no home bias in ties of the first and last events', () => {
  it('a goal in the same minute is first for either team about equally often', () => {
    let home = 0;
    let away = 0;
    for (let n = 0; n < 15_000; n += 1) {
      const goals = drawFacts(`M-${n.toString(16).padStart(12, '0')}`, SECRET).goals;
      const first = goals[0];
      const tie = goals.filter((g) => g.minute === first?.minute);
      if (tie.length === 2 && tie[0]?.team !== tie[1]?.team) {
        if (first?.team === 'home') home += 1;
        else away += 1;
      }
    }
    expect(home + away).toBeGreaterThan(40);
    expect(Math.abs(home - away) / (home + away)).toBeLessThan(0.35);
  });
});
