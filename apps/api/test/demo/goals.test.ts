import { CATALOGUE_IDS, MARKET_DEFS, instanceStart, parseOdds } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  configureLiveBudget,
  drawFacts,
  factsOf,
  generateMatch,
  modelProbabilities,
} from '../../src/demo/match-generator';

// T108 (D161): more goals, with prices that follow the new rates.
const SECRET = 'goals-secret-0123456789abcdef0123456';
const MINTED = Array.from({ length: 300 }, (_, n) => `M-${n.toString(16).padStart(12, '0')}`);
const SEEDS = [...CATALOGUE_IDS, ...MINTED];

beforeAll(() => {
  configureLiveBudget(1_000_000, 1_000_000);
});

describe('the goals of a match', () => {
  const matches = SEEDS.flatMap((id) =>
    [1, 2, 3, 4, 5].map((instance) => drawFacts(id, SECRET, instance, 'p-a').goals),
  );

  it('are about 4 a match on average', () => {
    const mean = matches.reduce((sum, goals) => sum + goals.length, 0) / matches.length;
    expect(mean).toBeGreaterThan(3.8);
    expect(mean).toBeLessThan(4.2);
  });

  it('come in the second half too, in most matches', () => {
    const withOne = matches.filter((goals) => goals.some((goal) => goal.minute > 45)).length;
    expect(withOne / matches.length).toBeGreaterThan(0.85);
  });
});

describe('the pre-match prices against the model they are drawn from', () => {
  it('offer every market and no selection that pays more than it is worth', () => {
    for (const id of SEEDS) {
      const probabilities = modelProbabilities(id);
      const slot = CATALOGUE_IDS.indexOf(id);
      const at = slot < 0 ? new Date('2026-12-18T12:00:00Z') : instanceStart(id, 100);
      const match = generateMatch(id, new Date(at.getTime() - 60_000), SECRET, 'p-a');
      expect(match.markets, id).toHaveLength(MARKET_DEFS.length);
      for (const market of match.markets) {
        const def = MARKET_DEFS.find((item) => item.id === market.market);
        let implied = 0;
        let real = 0;
        for (const selection of market.selections) {
          const p = probabilities[market.market]?.[def?.selections.indexOf(selection.label) ?? -1];
          const odds = Number(parseOdds(selection.odds)) / 100;
          const where = `${id} ${market.market} ${selection.label} @${selection.odds}`;
          expect(odds * (p ?? 1), where).toBeLessThanOrEqual(1);
          implied += 1 / odds;
          real += p ?? 0;
        }
        expect(implied, `${id} ${market.market}`).toBeGreaterThanOrEqual(real);
      }
    }
  });
});

describe('the goal model of the previous version', () => {
  // Timelines drawn by the version before D161, written down from it: bets open at the upgrade
  // are decided on these.
  const GOLDEN = [
    [
      'LM-05',
      116,
      '15h 47a 63h',
      '10a 11h 12a 15h 21a 22h 26a 38a 67a 79a 80h 82h 85h',
      '5a 50h 53a 64a 87h 90h',
    ],
    [
      'LM-100',
      117,
      '',
      '1h 5a 7a 13h 17a 22a 33h 35h 42h 57h 59h 63a 64h 73h 76h',
      '13a 35h 62h 64h 69h 75h 75a 84a',
    ],
    ['LM-144', 116, '', '4a 14a 35h 61h 70h 77a', '69a 89h'],
    [
      'M-0123456789ab',
      330_000,
      '39a 67a 74h 81a 88a',
      '2a 3h 14a 39h 61h 63a 79h 81a 83h 84a 89h',
      '2h 40a 61a',
    ],
  ] as const;

  it('draws byte for byte the same timeline', () => {
    const text = (events: readonly { minute: number; team: string }[]): string =>
      events.map((e) => `${String(e.minute)}${e.team[0] ?? ''}`).join(' ');
    for (const [id, instance, goals, corners, cards] of GOLDEN) {
      const viewer = { matchId: id, secret: 'golden-secret', instance, playerId: 'golden-player' };
      const facts = factsOf(viewer, 'pre-goals');
      expect([text(facts.goals), text(facts.corners), text(facts.cards)], id).toEqual([
        goals,
        corners,
        cards,
      ]);
    }
  });
});
