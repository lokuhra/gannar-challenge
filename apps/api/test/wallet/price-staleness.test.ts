import {
  CATALOGUE_IDS,
  HALF_REAL_MS,
  HALF_TIME_REAL_MS,
  MATCH_REAL_MS,
  clockAt,
  instanceOf,
  instanceStart,
  matchMinute,
  realTimeOfMatchSecond,
} from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import type { PriceGuard } from '../../src/wallet/reserve-checks';
import { ReserveService } from '../../src/wallet/reserve.service';
import { fixedRuleSet, reserve, reserveRequest, selection } from './reserve-helpers';

// T67 review M1: the suspension is checked at the API clock. A bet priced before a goal and
// decided after it (queued, or waiting for a lock) must be refused by the database.
const db = useTestDatabase();
const ID = 'LM-10';
const K = instanceStart(ID, 100).getTime();

async function isStale(eventId: string, pricedMs: number, decidedMs: number): Promise<boolean> {
  const { rows } = await db.pool.query<{ stale: boolean }>(
    'SELECT demo_price_is_stale($1, $2::timestamptz, $3::timestamptz) AS stale',
    [eventId, new Date(pricedMs).toISOString(), new Date(decidedMs).toISOString()],
  );
  return rows[0]?.stale ?? false;
}

beforeAll(async () => {
  await createPlayer(db.pool, 'ps-1', 100_000n);
});

describe('demo_price_is_stale', () => {
  it('demo_match_minute equals the clock of the contract at every boundary', async () => {
    const offsets = [
      -1,
      0,
      17_999,
      18_000,
      36_000,
      HALF_REAL_MS - 1,
      HALF_REAL_MS,
      HALF_REAL_MS + HALF_TIME_REAL_MS - 1,
      HALF_REAL_MS + HALF_TIME_REAL_MS,
      HALF_REAL_MS + HALF_TIME_REAL_MS + 17_999,
      HALF_REAL_MS + HALF_TIME_REAL_MS + 18_000,
      MATCH_REAL_MS - 1,
      MATCH_REAL_MS,
    ];
    for (const offset of offsets) {
      const clock = clockAt(K, K + offset);
      const { rows } = await db.pool.query<{ minute: number }>(
        'SELECT demo_match_minute($1, $2::timestamptz) AS minute',
        [ID, new Date(K + offset).toISOString()],
      );
      expect(rows[0]?.minute, String(offset)).toBe(clock.phase === 'FT' ? -1 : matchMinute(clock));
    }
  });

  it('is stale when the decision falls in another match minute, however short the gap', async () => {
    const goalMinute = realTimeOfMatchSecond(K, 30 * 60);
    expect(await isStale(ID, goalMinute - 100, goalMinute + 100)).toBe(true);
    expect(await isStale(ID, goalMinute + 9_000, goalMinute + 9_100)).toBe(false);
    expect(await isStale(ID, K - 100, K + 100)).toBe(true); // pre-match price, decided in play
  });

  it('is stale when the gap of a match in play is over 5 seconds, even within one minute', async () => {
    const minute = realTimeOfMatchSecond(K, 30 * 60);
    expect(await isStale(ID, minute + 1_000, minute + 7_000)).toBe(true);
    expect(await isStale(ID, minute + 1_000, minute + 5_000)).toBe(false);
  });

  it('is not stale for a pre-match price, or for a minted match inside its instance', async () => {
    expect(await isStale(ID, K - 3_600_000, K - 3_000_000)).toBe(false);
    const minted = 'M-0123456789ab';
    const start = instanceStart(minted, instanceOf(minted, new Date(K))).getTime();
    expect(await isStale(minted, start + 1_000, start + 600_000)).toBe(false);
  });
});

describe('the reserve', () => {
  it('rejects ODDS_CHANGED for a match in play priced a match minute ago', async () => {
    const now = Date.now();
    const playing = CATALOGUE_IDS.find((id) => {
      const kickoff = instanceStart(id, instanceOf(id, new Date(now))).getTime();
      return now >= kickoff + 20_000 && now < kickoff + MATCH_REAL_MS - 10_000;
    });
    if (playing === undefined) return; // the 30 seconds around a kickoff: nothing is mid-play
    const guard: PriceGuard = {
      verdict: () => ({ suspended: 0, changed: 0, pricedAt: new Date(now - 19_000) }),
    };
    const service = new ReserveService(
      new ReserveRepository(db.pool),
      fixedRuleSet(db.pool, 1),
      undefined,
      { prices: guard },
    );
    const response = await reserve(
      service,
      reserveRequest({
        playerId: 'ps-1',
        stake: '1.00',
        selections: [selection(playing, '2.00', { isLive: true })],
      }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_CHANGED']);
  });
});
