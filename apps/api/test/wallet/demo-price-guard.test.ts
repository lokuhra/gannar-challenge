import { type DemoMatch } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { DemoPriceGuard } from '../../src/demo/demo-price-guard';
import { generateMatch } from '../../src/demo/match-generator';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import { fixedRuleSet, reserve, reserveRequest, selection, walletState } from './reserve-helpers';

// T47, owner review: a reviewer will try to bet on a market whose outcome is already visible, or
// on a price the server no longer offers. The server decides: the guard runs in the same pure
// checks as the other hard limits and the rejection is recorded like any other decision.
const db = useTestDatabase();
useReconciliation(db);
const SECRET = 'price-guard-secret-0123456789abcdef';
const NOW = new Date();

const guard = new DemoPriceGuard(() => NOW, SECRET);
const service = (): ReserveService =>
  new ReserveService(new ReserveRepository(db.pool), fixedRuleSet(db.pool, 1), undefined, {
    prices: guard,
  });

function findMatch(isLive: boolean, accept: (m: DemoMatch) => boolean = () => true): DemoMatch {
  for (let n = 0; n < 500; n += 1) {
    const match = generateMatch(`M-guard-${String(n)}`, NOW, SECRET);
    if (match.isLive === isLive && accept(match)) return match;
  }
  throw new Error('no such match');
}

const pre = findMatch(false);
const live = findMatch(true, (m) => (m.live?.minute ?? 0) > 31);

beforeAll(async () => {
  for (const id of ['pg-1', 'pg-2', 'pg-3', 'pg-4', 'pg-5', 'pg-6']) {
    await createPlayer(db.pool, id, 100_000n);
  }
});

describe('T47 server-side price guard on reserve', () => {
  it('accepts the current server price of a pre-match and of a live market', async () => {
    const preMarket = pre.markets[0];
    const liveMarket = live.markets[0];
    const bets = [
      ['pg-1', pre, preMarket],
      ['pg-2', live, liveMarket],
    ] as const;
    for (const [playerId, match, market] of bets) {
      const odds = market?.selections[0]?.odds ?? '';
      const response = await reserve(
        service(),
        reserveRequest({
          playerId,
          stake: '1.00',
          selections: [
            selection(match.matchId, odds, { market: market?.market ?? '', isLive: match.isLive }),
          ],
        }),
      );
      expect(response.decision, `${playerId} ${market?.market ?? ''}`).toBe('ACCEPTED');
    }
  });

  it('rejects a stale or invented price with ODDS_CHANGED, and records the decision', async () => {
    const market = pre.markets[0];
    const response = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-3',
        stake: '1.00',
        selections: [selection(pre.matchId, '9.99', { market: market?.market ?? '' })],
      }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
    expect((await walletState(db.pool, 'pg-3')).held).toBe(0n);
  });
});

describe('T47 server-side price guard on reserve: closed markets and claims', () => {
  it('rejects a live bet that claims to be pre-match (cheaper limits) with ODDS_CHANGED', async () => {
    const market = live.markets[0];
    const response = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-4',
        stake: '1.00',
        selections: [
          selection(live.matchId, market?.selections[0]?.odds ?? '', {
            market: market?.market ?? '',
            isLive: false,
          }),
        ],
      }),
    );
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
  });

  it('rejects a market the live play already decided with MARKET_SUSPENDED', async () => {
    // The first quarter hour is over: its result is visible, so the market is closed.
    const decided = 'interval_result_0_15';
    expect(live.markets.map((m) => m.market)).not.toContain(decided);
    const response = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-5',
        stake: '1.00',
        selections: [selection(live.matchId, '2.00', { market: decided, isLive: true })],
      }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['MARKET_SUSPENDED']);
  });

  it('rejects an unknown market of a demo match, and leaves provider-priced events alone', async () => {
    const unknown = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-6',
        stake: '1.00',
        selections: [selection(pre.matchId, '2.00', { market: 'Match winner' })],
      }),
    );
    expect(unknown.reasonCodes).toEqual(['MARKET_SUSPENDED']);
    const other = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-6',
        stake: '1.00',
        selections: [selection('SIM-E001', '2.00', { market: 'Match winner' })],
      }),
    );
    expect(other.decision).toBe('ACCEPTED');
  });
});
