import { CATALOGUE_IDS, instanceOf } from 'contracts';
import { describe, expect, it } from 'vitest';
import { DemoPriceGuard } from '../../src/demo/demo-price-guard';
import { decideResults, generateMatch } from '../../src/demo/match-generator';
import { selection } from '../wallet/reserve-helpers';

// T47b N2: the timeline (and so the outcome) of a match instance belongs to one player.
const SECRET = 'secret-for-the-t47b-tests-0123456789';
const NOW = new Date('2026-12-18T20:30:00.000Z');

describe('per-player timelines', () => {
  const instance = instanceOf('LM-05', NOW);

  it('the same player always gets the same outcomes, another player other ones', () => {
    const a = decideResults('LM-05', SECRET, instance, 'p-a');
    expect(decideResults('LM-05', SECRET, instance, 'p-a')).toEqual(a);
    expect(decideResults('LM-05', SECRET, instance, 'p-b')).not.toEqual(a);
    expect(decideResults('LM-05', SECRET, instance + 1, 'p-a')).not.toEqual(a);
  });

  it('a second account cannot learn the outcome of the first: no player equals the anonymous view', () => {
    const anonymous = decideResults('LM-05', SECRET, instance);
    expect(decideResults('LM-05', SECRET, instance, 'p-a')).not.toEqual(anonymous);
  });

  // T113: its own timeout. The time is inherent: every match in play is priced for five players
  // (thousands of simulated futures per state), about 1.4 s alone and several times that shared.
  it(
    'a live match shows the score of the viewing player, stable for that player',
    { timeout: 30_000 },
    () => {
      const live = CATALOGUE_IDS.filter((id) => generateMatch(id, NOW, SECRET).live !== undefined);
      expect(live.length).toBeGreaterThan(0);
      const scores = new Set<string>();
      for (const id of live) {
        for (const player of ['p-a', 'p-b', 'p-c', 'p-d', 'p-e']) {
          const first = generateMatch(id, NOW, SECRET, player);
          expect(generateMatch(id, NOW, SECRET, player)).toEqual(first);
          scores.add(`${id}:${String(first.live?.homeScore)}-${String(first.live?.awayScore)}`);
        }
      }
      // Five players over every live match do not all see the same score.
      expect(scores.size).toBeGreaterThan(live.length);
    },
  );
});

describe('per-player prices', () => {
  it('the price guard compares with the view of the player who bets', () => {
    const players = ['p-a', 'p-b', 'p-c', 'p-d', 'p-e'];
    // A moment (explicit clock) at which a match is in play and open for all five players.
    let at = NOW;
    let id: string | undefined;
    for (let step = 0; step < 120 && id === undefined; step += 1) {
      at = new Date(NOW.getTime() + step * 3 * 60_000 + 7_000);
      id = CATALOGUE_IDS.find((item) =>
        players.every((player) => {
          const view = generateMatch(item, at, SECRET, player);
          return view.isLive && view.markets.length > 0 && !view.markets[0]?.isSuspended;
        }),
      );
    }
    if (id === undefined) throw new Error('no live match open for everyone in the next 6 hours');
    const guard = new DemoPriceGuard(() => at, SECRET);
    let differs = 0;
    for (const player of ['p-b', 'p-c', 'p-d', 'p-e']) {
      const mine = generateMatch(id, at, SECRET, 'p-a');
      const theirs = generateMatch(id, at, SECRET, player);
      const market = mine.markets.find((m) => theirs.markets.some((t) => t.market === m.market));
      const chosen = market?.selections[0];
      const other = theirs.markets
        .find((t) => t.market === market?.market)
        ?.selections.find((s) => s.selectionId === chosen?.selectionId);
      if (!market || !chosen || !other || other.odds === chosen.odds) continue;
      differs += 1;
      const leg = selection(id, chosen.odds, {
        market: market.market,
        isLive: true,
        selectionId: chosen.selectionId,
      });
      expect(guard.verdict([leg], 'p-a')).toMatchObject({ suspended: 0, changed: 0 });
      expect(guard.verdict([leg], player).changed).toBe(1);
    }
    expect(differs).toBeGreaterThan(0);
  });
});
