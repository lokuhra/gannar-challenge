import { beforeAll, describe, expect, it } from 'vitest';
import { DecisionsRepository } from '../../src/backoffice/decisions/decisions.repository';
import { createPlayer } from './fixtures';
import { useTestDatabase } from './test-database';
import {
  acceptedBet,
  debitRequest,
  operationsServiceFor,
  settleRequest,
} from '../wallet/operations-helpers';
import { assertReconciled } from '../wallet/reconciliation-helper';
import { reserve, reserveRequest, reserveServiceFor } from '../wallet/reserve-helpers';

// T52 (D133): the demo data moves from EUR to USD in one audited transaction, amounts unchanged.
// The database is seeded the way production was: EUR wallets, bets in every state, ledger rows,
// accepted and rejected decisions that name EUR.
const db = useTestDatabase();

const CONVERT = `SELECT convert_demo_currency('EUR', 'USD', 'T52 test') AS result`;

interface Totals {
  wallets: Record<string, string>;
  ledger: string;
  bets: string;
  decisions: string;
}

async function totals(): Promise<Totals> {
  const wallets = await db.pool.query<{ player_id: string; row: string }>(
    `SELECT player_id, concat_ws('|', balance, held, exposure, opening_balance) AS row
     FROM wallets ORDER BY player_id`,
  );
  const ledger = await db.pool.query<{ row: string }>(
    `SELECT coalesce(md5(string_agg(concat_ws('|', entry_id, player_id, reserve_id, kind, balance_delta, held_delta),
                                    ',' ORDER BY entry_id)), '') AS row FROM ledger`,
  );
  const bets = await db.pool.query<{ row: string }>(
    `SELECT coalesce(md5(string_agg(concat_ws('|', reserve_id, state, stake, potential_payout, payout),
                                    ',' ORDER BY reserve_id)), '') AS row FROM bets`,
  );
  const decisions = await db.pool.query<{ row: string }>(
    `SELECT count(*)::text AS row FROM decisions`,
  );
  return {
    wallets: Object.fromEntries(wallets.rows.map((r) => [r.player_id, r.row])),
    ledger: ledger.rows[0]?.row ?? '',
    bets: bets.rows[0]?.row ?? '',
    decisions: decisions.rows[0]?.row ?? '',
  };
}

async function currencies(table: 'wallets' | 'bets'): Promise<string[]> {
  const { rows } = await db.pool.query<{ currency: string }>(
    `SELECT DISTINCT currency FROM ${table} ORDER BY currency`,
  );
  return rows.map((row) => row.currency);
}

beforeAll(async () => {
  for (const id of ['eur-1', 'eur-2']) {
    await createPlayer(db.pool, id, 100_000n);
    await db.pool.query(`UPDATE wallets SET currency = 'EUR' WHERE player_id = $1`, [id]);
  }
  const service = reserveServiceFor(db.pool);
  const operations = operationsServiceFor(db.pool);
  const open = await acceptedBet(service, {
    playerId: 'eur-1',
    currency: 'EUR',
    reserveId: 'R-open',
  });
  const debited = await acceptedBet(service, {
    playerId: 'eur-1',
    currency: 'EUR',
    reserveId: 'R-debited',
  });
  const settled = await acceptedBet(service, {
    playerId: 'eur-2',
    currency: 'EUR',
    reserveId: 'R-settled',
  });
  await operations.debit(debitRequest(debited));
  await operations.debit(debitRequest(settled));
  await operations.settle(settleRequest(settled, 'WON', '20.00'));
  // A rejected decision: the wallet is EUR, the request says USD (its explanation names EUR).
  const rejected = await reserve(
    service,
    reserveRequest({ playerId: 'eur-1', currency: 'USD', reserveId: 'R-rejected' }),
  );
  expect(rejected.decision).toBe('REJECTED');
  expect(open.reserveId).toBe('R-open');
});

describe('convert_demo_currency: EUR to USD, amounts untouched', () => {
  it('starts from a reconciled EUR database', async () => {
    expect(await currencies('wallets')).toEqual(['EUR']);
    expect(await currencies('bets')).toEqual(['EUR']);
    await assertReconciled(db.pool);
  });

  it('converts wallets and bets in one call, leaves decisions alone; money and ledger are identical', async () => {
    const before = await totals();
    const { rows } = await db.pool.query<{ result: Record<string, unknown> }>(CONVERT);
    expect(rows[0]?.result).toMatchObject({
      wallets: 2,
      bets: 3,
      reconciledBefore: true,
      reconciledAfter: true,
    });
    expect(await currencies('wallets')).toEqual(['USD']);
    expect(await currencies('bets')).toEqual(['USD']);
    expect(await totals()).toEqual(before);
    // The audit trail is never rewritten: decisions keep the currency they were taken in (D143).
    const kept = await db.pool.query(
      `SELECT 1 FROM decisions WHERE explanation::text LIKE '%"EUR"%'`,
    );
    expect(kept.rowCount).toBeGreaterThan(0);
    const shown = await new DecisionsRepository(db.pool).list({}, 50);
    expect(shown.some((row) => row.currency === 'EUR')).toBe(true);
    await assertReconciled(db.pool);
  });

  it('is audited: one append-only row per run with counts and the reconciliation verdicts', async () => {
    const { rows } = await db.pool.query<Record<string, unknown>>(
      `SELECT * FROM currency_conversions WHERE actor = 'T52 test'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      from_currency: 'EUR',
      to_currency: 'USD',
      actor: 'T52 test',
      wallets_converted: 2,
      bets_converted: 3,
      reconciled_before: true,
      reconciled_after: true,
    });
    await expect(db.pool.query(`UPDATE currency_conversions SET actor = 'x'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(db.pool.query('DELETE FROM currency_conversions')).rejects.toThrow(/append-only/);
  });
});

describe('convert_demo_currency: reruns, refusals and what follows', () => {
  it('is idempotent: a second run converts nothing, changes nothing and is audited as a no-op', async () => {
    const before = await totals();
    const { rows } = await db.pool.query<{ result: Record<string, unknown> }>(CONVERT);
    expect(rows[0]?.result).toMatchObject({ wallets: 0, bets: 0 });
    expect(await totals()).toEqual(before);
    const audit = await db.pool.query(
      'SELECT wallets_converted FROM currency_conversions ORDER BY converted_at',
    );
    // The migration itself ran on the empty database first (0), then the seeded run (2), then this one (0).
    expect(audit.rows.map((r: { wallets_converted: number }) => r.wallets_converted)).toEqual([
      0, 2, 0,
    ]);
    await assertReconciled(db.pool);
  });

  it('refuses to convert a database that does not reconcile (nothing is changed)', async () => {
    await createPlayer(db.pool, 'eur-broken', 5_000n);
    await db.pool.query(
      `UPDATE wallets SET currency = 'EUR', balance = 4000 WHERE player_id = 'eur-broken'`,
    );
    await expect(db.pool.query(CONVERT)).rejects.toThrow(/reconcil/i);
    expect(await currencies('wallets')).toEqual(['EUR', 'USD']);
    await db.pool.query(`UPDATE wallets SET balance = 5000 WHERE player_id = 'eur-broken'`);
  });

  it('keeps working afterwards: a USD reserve is accepted, a EUR one is CURRENCY_MISMATCH', async () => {
    const service = reserveServiceFor(db.pool);
    const ok = await reserve(service, reserveRequest({ playerId: 'eur-2', currency: 'USD' }));
    expect(ok.decision).toBe('ACCEPTED');
    const bad = await reserve(service, reserveRequest({ playerId: 'eur-2', currency: 'EUR' }));
    expect(bad.reasonCodes).toEqual(['CURRENCY_MISMATCH']);
  });
});
