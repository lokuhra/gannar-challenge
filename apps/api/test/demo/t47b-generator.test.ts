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

  it('a live match shows the score of the viewing player, stable for that player', () => {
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
  });

  it('the price guard compares with the view of the player who bets', () => {
    const guard = new DemoPriceGuard(() => NOW, SECRET);
    const id = CATALOGUE_IDS.find((item) => generateMatch(item, NOW, SECRET).live !== undefined);
    if (id === undefined) throw new Error('no live match in the catalogue now');
    let differs = 0;
    for (const player of ['p-b', 'p-c', 'p-d', 'p-e']) {
      const mine = generateMatch(id, NOW, SECRET, 'p-a');
      const theirs = generateMatch(id, NOW, SECRET, player);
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
