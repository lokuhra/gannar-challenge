import { FIXTURE_CYCLE_MS } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import type { PriceGuard } from '../../src/wallet/reserve-checks';
import { ReserveService } from '../../src/wallet/reserve.service';
import { reserve, reserveRequest, selection, fixedRuleSet } from './reserve-helpers';

// T47c #3: the guard prices on the API clock, the closing and created_at use the database clock.
// A bet priced in one instance of a match and decided in the next one must not be accepted.
const db = useTestDatabase();
const guardPricedAt = (pricedAt: Date): PriceGuard => ({
  verdict: () => ({ suspended: 0, changed: 0, pricedAt }),
});
const serviceWith = (pricedAt: Date): ReserveService =>
  new ReserveService(new ReserveRepository(db.pool), fixedRuleSet(db.pool, 1), undefined, {
    prices: guardPricedAt(pricedAt),
  });

beforeAll(async () => {
  await createPlayer(db.pool, 'ib-1', 100_000n);
});

describe('the instance the guard priced is the instance that decides', () => {
  it('rejects ODDS_CHANGED when the price was made in another instance of the event', async () => {
    const earlier = new Date(Date.now() - FIXTURE_CYCLE_MS); // the previous fixture of the slot
    const response = await reserve(
      serviceWith(earlier),
      reserveRequest({ playerId: 'ib-1', stake: '1.00', selections: [selection('LM-10')] }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
  });

  it('accepts it when the price and the decision are in the same instance', async () => {
    const response = await reserve(
      serviceWith(new Date()),
      reserveRequest({ playerId: 'ib-1', stake: '1.00', selections: [selection('LM-10')] }),
    );
    expect(response.decision).toBe('ACCEPTED');
  });
});
