import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  eventLiabilityUsed,
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
} from './reserve-helpers';

// T47: a match has many markets (D130). The house liability is kept per event, the whole match,
// so bets on different markets of one match share one cap: the cap is the conservative bound of
// the worst outcome of the match, whatever market each bet is on.
const db = useTestDatabase();
useReconciliation(db);
const VERSION = 2;
const MARKETS = ['total_goals_2_5', 'correct_score', 'first_goal', 'cards_1x2'] as const;

beforeAll(async () => {
  await publishRuleSet(db.pool, VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, eventLiability: { base: '10.00' } },
  }));
  for (const id of ['lm-1', 'lm-2', 'lm-3', 'lm-4', 'lm-5']) {
    await createPlayer(db.pool, id, 100_000n);
  }
});

describe('T47 event liability across the markets of one match', () => {
  it('adds the bets of every market to one event liability and enforces one cap', async () => {
    const service = reserveServiceFor(db.pool, VERSION);
    const decisions: string[] = [];
    for (const [index, market] of MARKETS.entries()) {
      const outcome = await reserve(
        service,
        reserveRequest({
          playerId: `lm-${String(index + 1)}`,
          stake: '3.00',
          selections: [selection('LM-01', '2.00', { market })],
        }),
      );
      decisions.push(`${outcome.decision}${outcome.reasonCodes.join(',')}`);
    }
    // 3 x 3.00 of net liability fit under 10.00; the fourth (12.00) does not, on its own market.
    expect(decisions).toEqual([
      'ACCEPTED',
      'ACCEPTED',
      'ACCEPTED',
      'REJECTEDEVENT_LIABILITY_LIMIT',
    ]);
    expect(await eventLiabilityUsed(db.pool, 'LM-01')).toBe(900n);
  });

  it('keeps another match of the catalogue independent', async () => {
    const outcome = await reserve(
      reserveServiceFor(db.pool, VERSION),
      reserveRequest({
        playerId: 'lm-5',
        stake: '3.00',
        selections: [selection('LM-02', '2.00', { market: 'cards_1x2' })],
      }),
    );
    expect(outcome.decision).toBe('ACCEPTED');
    expect(await eventLiabilityUsed(db.pool, 'LM-02')).toBe(300n);
  });
});
