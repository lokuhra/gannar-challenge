import { DEFAULT_DAILY_NET_LOSS, type ReserveRequest, type ReserveResponse } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  acceptedBet,
  cancelRequest,
  debitRequest,
  elapseHold,
  expectReconciled,
  expiryFor,
  operationsServiceFor,
  settleRequest,
} from './operations-helpers';
import {
  countRows,
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  setPlayerLevel,
  selection,
  walletState,
} from './reserve-helpers';
import { assertReconciled } from './reconciliation-helper';

// spec 002 CA-9: a player's net loss of the UTC day plus the new stake never exceeds the limit.
const db = useTestDatabase({ keepDemoAccounts: true });
/** Rule set 2: daily net loss limit 30.00, velocity out of the way. */
const SMALL = 2;
let playerSequence = 0;

beforeAll(async () => {
  await publishRuleSet(db.pool, SMALL, (rules) => ({
    ...rules,
    limits: {
      ...rules.limits,
      dailyNetLoss: { base: '30.00', live: '20.00' },
      velocityPer10s: { base: '1000' },
    },
  }));
});

async function freshPlayer(): Promise<string> {
  playerSequence += 1;
  const playerId = `dl-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 100_000n);
  return playerId;
}

const service = (): ReturnType<typeof reserveServiceFor> => reserveServiceFor(db.pool, SMALL);
const operations = (): ReturnType<typeof operationsServiceFor> => operationsServiceFor(db.pool);

async function ask(playerId: string, stake = '10.00'): Promise<ReserveResponse> {
  return reserve(service(), reserveRequest({ playerId, stake }));
}

async function reasons(playerId: string, stake = '10.00'): Promise<string[]> {
  return (await ask(playerId, stake)).reasonCodes;
}

/** A bet of `stake` (odds 2.00) that is accepted and charged. */
async function debited(playerId: string, stake = '10.00'): Promise<ReserveRequest> {
  const bet = await acceptedBet(service(), { playerId, stake });
  await operations().debit(debitRequest(bet, stake));
  return bet;
}

/** Makes everything charged or paid so far belong to the previous UTC day. */
async function moveToYesterday(playerId: string): Promise<void> {
  await db.pool.query('ALTER TABLE ledger DISABLE TRIGGER ledger_append_only');
  await db.pool.query(
    "UPDATE ledger SET created_at = created_at - interval '1 day' WHERE player_id = $1",
    [playerId],
  );
  await db.pool.query('ALTER TABLE ledger ENABLE TRIGGER ledger_append_only');
  await db.pool.query('UPDATE player_daily_loss SET day = day - 1 WHERE player_id = $1', [
    playerId,
  ]);
}

describe('spec 002 CA-9: daily net loss limit', () => {
  it('accepts up to the limit exactly and rejects one cent more, moving no money', async () => {
    const playerId = await freshPlayer();
    expect(await reasons(playerId)).toEqual([]);
    expect(await reasons(playerId)).toEqual([]);
    expect(await reasons(playerId)).toEqual([]);
    const before = await walletState(db.pool, playerId);

    const response = await ask(playerId, '0.10');

    expect(response.reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
    expect(await walletState(db.pool, playerId)).toEqual(before);
    expect(await countRows(db.pool, 'ledger', playerId)).toBe(3);
    const { rows } = await db.pool.query<{ checks: unknown[] }>(
      `SELECT explanation -> 'limitChecks' AS checks FROM decisions WHERE decision_id = $1`,
      [response.decisionId],
    );
    expect(rows[0]?.checks).toContainEqual({
      code: 'DAILY_LOSS_LIMIT',
      value: '30.10',
      limit: '30.00',
      isPassed: false,
    });
  });

  it('counts a lost stake and takes a payout received today off the loss', async () => {
    const playerId = await freshPlayer();
    const lost = await debited(playerId);
    await operations().settle(settleRequest(lost, 'LOST'));
    const won = await debited(playerId);
    await operations().settle(settleRequest(won, 'WON', '20.00'));
    // Charged 20.00, received 20.00: the whole limit is free again.
    expect(await reasons(playerId, '30.01')).toEqual(['DAILY_LOSS_LIMIT']);
    expect(await reasons(playerId, '30.00')).toEqual([]);
    await expectReconciled(db.pool, playerId);
  });

  it('frees the loss on cancel, expiry and void of a bet of today', async () => {
    const playerId = await freshPlayer();
    const cancelledHold = await acceptedBet(service(), { playerId });
    const expired = await acceptedBet(service(), { playerId });
    const cancelledDebit = await debited(playerId);
    expect(await reasons(playerId)).toEqual(['DAILY_LOSS_LIMIT']);

    await operations().cancel(cancelRequest(cancelledHold));
    await elapseHold(db.pool, expired.reserveId);
    await expiryFor(db.pool).expireHolds(10);
    await operations().cancel(cancelRequest(cancelledDebit));
    const voided = await debited(playerId);
    await operations().settle(settleRequest(voided, 'VOID'));

    expect(await reasons(playerId, '30.00')).toEqual([]);
    await expectReconciled(db.pool, playerId);
  });

  it('is not reset by a demo top-up', async () => {
    await db.pool.query(
      "UPDATE wallets SET balance = 3000, opening_balance = 3000 WHERE player_id = 'player1'",
    );
    const lost = await debited('player1', '30.00');
    await operations().settle(settleRequest(lost, 'LOST'));
    await db.pool.query("SELECT * FROM demo_topup('player1', 'k1', 100, 100000, 0)");

    expect(await reasons('player1')).toEqual(['DAILY_LOSS_LIMIT']);
  });
});

describe('spec 002 CA-9: live bets', () => {
  it('applies the live limit to a bet with a live selection', async () => {
    const playerId = await freshPlayer();
    const liveAsk = (stake: string): Promise<ReserveResponse> =>
      reserve(
        service(),
        reserveRequest({
          playerId,
          stake,
          selections: [selection('DL-LIVE', '2.00', { isLive: true })],
        }),
      );
    expect((await liveAsk('10.00')).reasonCodes).toEqual([]);

    expect((await liveAsk('10.01')).reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
    expect((await liveAsk('10.00')).reasonCodes).toEqual([]);
    // The same player still has the pre-match limit of 30.00.
    expect(await reasons(playerId, '10.00')).toEqual([]);
    await assertReconciled(db.pool);
  });
});

describe('spec 002 CA-9: the UTC day, levels, concurrency and older rule sets', () => {
  it('starts at zero on a new UTC day, but an open hold of yesterday still counts', async () => {
    const playerId = await freshPlayer();
    await debited(playerId);
    await acceptedBet(service(), { playerId });
    await moveToYesterday(playerId);

    expect(await reasons(playerId, '20.01')).toEqual(['DAILY_LOSS_LIMIT']);
    expect(await reasons(playerId, '20.00')).toEqual([]);
  });

  it('gives no credit today for the refund of a charge of an earlier day', async () => {
    const playerId = await freshPlayer();
    const cancelled = await debited(playerId);
    const voided = await debited(playerId);
    await moveToYesterday(playerId);
    await operations().cancel(cancelRequest(cancelled));
    await operations().settle(settleRequest(voided, 'VOID'));

    expect(await reasons(playerId, '30.01')).toEqual(['DAILY_LOSS_LIMIT']);
  });

  it('counts the payout of a late settle on the day it arrives', async () => {
    const playerId = await freshPlayer();
    const bet = await debited(playerId);
    await moveToYesterday(playerId);
    await operations().settle(settleRequest(bet, 'WON', '20.00'));

    expect(await reasons(playerId, '50.00')).toEqual([]);
    expect(await reasons(playerId, '0.10')).toEqual(['DAILY_LOSS_LIMIT']);
  });

  it('scales the limit with the player level', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'MEDIUM');
    expect(await reasons(playerId, '15.01')).toEqual(['DAILY_LOSS_LIMIT']);
    expect(await reasons(playerId, '15.00')).toEqual([]);
  });

  it('never lets concurrent bets of one player pass the limit together', async () => {
    const playerId = await freshPlayer();

    const responses = await Promise.all(Array.from({ length: 20 }, () => ask(playerId)));

    expect(responses.filter((r) => r.decision === 'ACCEPTED')).toHaveLength(3);
    expect((await walletState(db.pool, playerId)).held).toBe(3000n);
  });

  it('applies the default to a rule set published before the limit existed', async () => {
    expect(DEFAULT_DAILY_NET_LOSS).toBe('25000.00');
    const playerId = await freshPlayer();
    await db.pool.query(
      `INSERT INTO player_daily_loss (player_id, day, net)
       VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 2499000)`,
      [playerId],
    );
    const v1 = reserveServiceFor(db.pool, 1);
    const over = await reserve(v1, reserveRequest({ playerId, stake: '10.01' }));
    const exact = await reserve(v1, reserveRequest({ playerId, stake: '10.00' }));

    expect(over.reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
    expect(exact.reasonCodes).toEqual([]);
    // The counter written above has no ledger behind it: leave the database reconcilable.
    await db.pool.query('DELETE FROM player_daily_loss WHERE player_id = $1', [playerId]);
    await assertReconciled(db.pool);
  });
});
