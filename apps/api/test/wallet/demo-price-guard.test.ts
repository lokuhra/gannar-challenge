import { CATALOGUE_IDS, type DemoMatch, type Selection } from 'contracts';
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
const PLAYERS = ['pg-1', 'pg-2', 'pg-3', 'pg-4', 'pg-5', 'pg-6'];
/**
 * A fixed moment at which some catalogue match is in play past minute 31 and, for every player of
 * these tests, offers open markets (not locked by a goal that second). The clock is explicit: the
 * test never depends on the wall clock (T56a, T67).
 */
const NOW = ((): Date => {
  for (let step = 0; step < 400; step += 1) {
    const at = new Date(Date.UTC(2026, 11, 18, 12, 0, 0) + step * 7 * 60_000 + 13_000);
    const found = CATALOGUE_IDS.some((id) =>
      PLAYERS.every((player) => {
        const match = generateMatch(id, at, SECRET, player);
        return (
          match.isLive &&
          (match.live?.minute ?? 0) > 31 &&
          match.live?.running === true &&
          match.markets.length > 0 &&
          match.markets.every((market) => !market.isSuspended)
        );
      }),
    );
    if (found) return at;
  }
  throw new Error('no moment with a live match');
})();

const guard = new DemoPriceGuard(() => NOW, SECRET);
const service = (): ReserveService =>
  new ReserveService(new ReserveRepository(db.pool), fixedRuleSet(db.pool, 1), undefined, {
    // The clock of these tests is a fixed moment, not the database's: no `pricedAt` (T47c has its own test).
    prices: {
      verdict: (selections, playerId) => {
        const { suspended, changed } = guard.verdict(selections, playerId);
        return { suspended, changed };
      },
    },
  });

function findMatch(isLive: boolean, accept: (m: DemoMatch) => boolean = () => true): DemoMatch {
  for (const id of CATALOGUE_IDS) {
    const match = generateMatch(id, NOW, SECRET);
    // A pre-match, or one in play: never a finished one (it offers nothing).
    if (match.isLive === isLive && (isLive || match.phase === 'PRE') && accept(match)) return match;
  }
  throw new Error('no such match');
}

/** A reserve selection of the n-th selection of a market, with its id (T47a H1). */
function pickOf(
  match: DemoMatch,
  market: DemoMatch['markets'][number] | undefined,
  index = 0,
): Selection {
  const chosen = market?.selections[index];
  return selection(match.matchId, chosen?.odds ?? '', {
    market: market?.market ?? '',
    isLive: match.isLive,
    selectionId: chosen?.selectionId ?? '',
  });
}

const pre = findMatch(false);
const live = findMatch(true, (m) =>
  PLAYERS.every((player) => {
    const view = generateMatch(m.matchId, NOW, SECRET, player);
    return (
      (view.live?.minute ?? 0) > 31 &&
      view.live?.running === true &&
      view.markets.length > 0 &&
      view.markets.every((market) => !market.isSuspended)
    );
  }),
);
/** A live match is drawn from the timeline of the viewing player (T47b), and so is its price. */
const liveFor = (playerId: string): DemoMatch => generateMatch(live.matchId, NOW, SECRET, playerId);

beforeAll(async () => {
  for (const id of PLAYERS) {
    await createPlayer(db.pool, id, 100_000n);
  }
});

describe('T47 server-side price guard on reserve', () => {
  it('accepts the current server price of a pre-match and of a live market', async () => {
    const preMarket = pre.markets[0];
    const liveView = liveFor('pg-2');
    const liveMarket = liveView.markets[0];
    const bets = [
      ['pg-1', pre, preMarket],
      ['pg-2', liveView, liveMarket],
    ] as const;
    for (const [playerId, match, market] of bets) {
      const response = await reserve(
        service(),
        reserveRequest({ playerId, stake: '1.00', selections: [pickOf(match, market)] }),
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
        selections: [
          selection(pre.matchId, '9.99', {
            market: market?.market ?? '',
            selectionId: market?.selections[0]?.selectionId ?? '',
          }),
        ],
      }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
    expect((await walletState(db.pool, 'pg-3')).held).toBe(0n);
  });
});

describe('T47 server-side price guard on reserve: closed markets and claims', () => {
  it('rejects a live bet that claims to be pre-match (cheaper limits) with ODDS_CHANGED', async () => {
    const view = liveFor('pg-4');
    const market = view.markets[0];
    const response = await reserve(
      service(),
      reserveRequest({
        playerId: 'pg-4',
        stake: '1.00',
        selections: [{ ...pickOf(view, market), isLive: false }],
      }),
    );
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
  });

  it('rejects a market the live play already decided with MARKET_SUSPENDED', async () => {
    // The first quarter hour is over: its result is visible, so the market is closed.
    const decided = 'interval_result_0_15';
    expect(liveFor('pg-5').markets.map((m) => m.market)).not.toContain(decided);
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
