import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { ReconciliationService } from '../../src/reconciliation/reconciliation.service';
import { call, DEMO_VIEWER, login } from '../backoffice/backoffice-helpers';
import { PROVIDER_KEY, postWallet, startApi } from '../idempotency/http-app';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, selection } from '../wallet/reserve-helpers';

// T55a (D925): the public demo wallets can be drained, so a player may top their own wallet back up to
// 1,000.00 through an audited append-only entry, once the available balance is below 500.00.
const db = useTestDatabase({ keepDemoAccounts: true });
useReconciliation(db);
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

async function topup(
  playerId: string,
  key: string,
  providerKey: string | null = PROVIDER_KEY,
): Promise<Answer> {
  const response = await app.inject({
    method: 'POST',
    url: `/v1/demo/players/${playerId}/topup`,
    headers: {
      'content-type': 'application/json',
      ...(providerKey === null ? {} : { 'x-provider-key': providerKey }),
    },
    payload: JSON.stringify({ key }),
  });
  return { status: response.statusCode, body: response.json<Record<string, unknown>>() };
}

let accounts = 0;
/** A new demo account (a copy of player1: same hash, 1,000.00 USD), so each test starts from a full wallet. */
async function newAccount(): Promise<string> {
  accounts += 1;
  const id = `tp-${String(accounts)}`;
  await db.pool.query(
    `INSERT INTO players (player_id, display_name, profile, password_hash)
     SELECT $1::text, $1::text, profile, password_hash FROM players WHERE player_id = 'player1'`,
    [id],
  );
  await db.pool.query(
    `INSERT INTO wallets (player_id, currency, opening_balance, balance) VALUES ($1, 'USD', 100000, 100000)`,
    [id],
  );
  return id;
}

let eventCounter = 0;
/** One accepted and debited bet, settled as lost: the stake is gone for good and no bet stays open. */
async function spend(playerId: string, stake: string): Promise<void> {
  const request = await openBet(playerId, stake);
  const settled = await postWallet(app, 'settle', {
    reserveId: request,
    playerId,
    result: 'LOST',
    payout: '0.00',
  });
  expect(settled.status).toBe(200);
}

/** One accepted and debited bet that stays open; returns its reserve id. */
async function openBet(playerId: string, stake: string): Promise<string> {
  eventCounter += 1;
  const request = reserveRequest({
    playerId,
    stake,
    selections: [selection(`E-topup-${String(eventCounter)}`)],
  });
  const reserved = await postWallet(app, 'reserve', request);
  expect(reserved.body['decision']).toBe('ACCEPTED');
  const debit = await postWallet(app, 'debit', {
    reserveId: request.reserveId,
    playerId,
    amount: stake,
  });
  expect(debit.status).toBe(200);
  return request.reserveId;
}

async function balanceOf(playerId: string): Promise<string> {
  const { rows } = await db.pool.query<{ balance: string }>(
    'SELECT balance::text FROM wallets WHERE player_id = $1',
    [playerId],
  );
  return rows[0]?.balance ?? 'none';
}

const topupRows = async (playerId: string): Promise<number> =>
  Number(
    (
      await db.pool.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM ledger WHERE kind = 'DEMO_TOPUP' AND player_id = $1",
        [playerId],
      )
    ).rows[0]?.n,
  );

describe('POST /v1/demo/players/{id}/topup', () => {
  it('does nothing while the available balance is at or above 500.00', async () => {
    const answer = await topup('player1', 'k-not-needed');
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      outcome: 'NOT_NEEDED',
      amount: '0.00',
      balance: { total: '1000.00' },
    });
    expect(await topupRows('player1')).toBe(0);
  });

  it('tops the wallet back up to 1,000.00 once the player is below 500.00, and reconciliation still holds', async () => {
    await spend('player2', '400.00');
    await spend('player2', '400.00');
    expect(await balanceOf('player2')).toBe('20000');
    const answer = await topup('player2', 'k-topup-1');
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      outcome: 'TOPPED_UP',
      amount: '800.00',
      balance: { total: '1000.00', held: '0.00', available: '1000.00' },
    });
    expect(await balanceOf('player2')).toBe('100000');
    expect(await topupRows('player2')).toBe(1);
  });

  it('replays the same key without a second credit', async () => {
    await spend('player3', '400.00');
    await spend('player3', '400.00');
    const first = await topup('player3', 'k-replay');
    const again = await topup('player3', 'k-replay');
    expect(again.body).toEqual(first.body);
    expect(await topupRows('player3')).toBe(1);
    expect(await balanceOf('player3')).toBe('100000');
  });

  it('waits a cooldown before the next top-up of the same account', async () => {
    await spend('player4', '400.00');
    await spend('player4', '400.00');
    expect((await topup('player4', 'k-cool-1')).body['outcome']).toBe('TOPPED_UP');
    await spend('player4', '400.00');
    await spend('player4', '400.00');
    const second = await topup('player4', 'k-cool-2');
    expect(second.status).toBe(200);
    expect(second.body['outcome']).toBe('COOLDOWN');
    expect(Number(second.body['retryAfterSeconds'])).toBeGreaterThan(0);
    expect(await balanceOf('player4')).toBe('20000');
    expect(await topupRows('player4')).toBe(1);
  });
});

describe('POST /v1/demo/players/{id}/topup rules (T55b)', () => {
  it('does not refill a player who staked the wallet on an open bet (no farming)', async () => {
    const fresh = await newAccount();
    await spend(fresh, '100.00');
    await openBet(fresh, '450.00');
    // available 450.00 is under 500.00, but 450.00 of balance + 450.00 on an open bet is not "lost everything"
    expect(await balanceOf(fresh)).toBe('45000');
    const refused = await topup(fresh, 'k-farm');
    expect(refused.body).toMatchObject({ outcome: 'NOT_NEEDED', amount: '0.00' });
    expect(await topupRows(fresh)).toBe(0);
  });

  it('a replay of the key answers with the balance of that top-up, not today', async () => {
    const fresh = await newAccount();
    await spend(fresh, '400.00');
    await spend(fresh, '400.00');
    const first = await topup(fresh, 'k-replay-balance');
    expect(first.body).toMatchObject({ outcome: 'TOPPED_UP', balance: { total: '1000.00' } });
    await spend(fresh, '10.00');
    const again = await topup(fresh, 'k-replay-balance');
    expect(again.body).toEqual(first.body);
  });

  it('writes the credit as a ledger row of its own kind, with no bet', async () => {
    const fresh = await newAccount();
    await spend(fresh, '400.00');
    await spend(fresh, '400.00');
    await topup(fresh, 'k-ledger-row');
    const { rows } = await db.pool.query<{
      reserve_id: string | null;
      topup_id: string;
      balance_delta: string;
    }>(
      "SELECT reserve_id, topup_id, balance_delta::text FROM ledger WHERE kind = 'DEMO_TOPUP' AND player_id = $1",
      [fresh],
    );
    expect(rows).toEqual([{ reserve_id: null, topup_id: 'k-ledger-row', balance_delta: '80000' }]);
  });
});

describe('top-ups and reconciliation (T55b)', () => {
  it('every reconciliation query agrees after top-ups racing with bets (T55b)', async () => {
    const fresh = await newAccount();
    await spend(fresh, '400.00');
    await spend(fresh, '400.00');
    const bets = Array.from({ length: 5 }, () => spend(fresh, '1.00').catch(() => undefined));
    const topups = Array.from({ length: 5 }, (_, index) => topup(fresh, `k-all-${String(index)}`));
    await Promise.all([...bets, ...topups]);
    expect((await new ReconciliationService(db.pool).reconcile()).status).toBe('OK');
    const ok = await db.pool.query<{ ok: boolean }>('SELECT wallets_reconcile_ok() AS ok');
    expect(ok.rows[0]?.ok).toBe(true);
    // the chaos harness check (loadtest/chaos/chaos-load.ts, offLedger)
    const off = await db.pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM wallets w
      LEFT JOIN (SELECT player_id, sum(balance_delta) AS b, sum(held_delta) AS h FROM ledger GROUP BY player_id) l USING (player_id)
      WHERE w.balance <> w.opening_balance + coalesce(l.b, 0) OR w.held <> coalesce(l.h, 0)`);
    expect(off.rows[0]?.n).toBe('0');
    // what k6 and the chaos run read: the server report
    const cookie = await login(app, DEMO_VIEWER);
    const report = await call(app, 'GET', '/v1/backoffice/reconciliation', { cookie });
    expect(report.body).toMatchObject({ status: 'OK', mismatches: 0, negativeBalances: 0 });
  });
});

describe('top-ups in the append-only ledger (T55b)', () => {
  it('keeps the ledger append-only for the app role, top-up rows included', async () => {
    const fresh = await newAccount();
    await spend(fresh, '400.00');
    await spend(fresh, '400.00');
    await topup(fresh, 'k-append-only');
    await expect(
      db.pool.query("UPDATE ledger SET balance_delta = 1 WHERE kind = 'DEMO_TOPUP'"),
    ).rejects.toThrow(/append-only/);
    await expect(db.pool.query("DELETE FROM ledger WHERE kind = 'DEMO_TOPUP'")).rejects.toThrow(
      /append-only/,
    );
    const privileges = await db.pool.query<{ p: string }>(
      "SELECT privilege_type AS p FROM information_schema.role_table_grants WHERE grantee = 'gannar_app' AND table_name = 'ledger'",
    );
    expect(privileges.rows.map((row) => row.p)).not.toEqual(expect.arrayContaining(['UPDATE']));
    expect(privileges.rows.map((row) => row.p)).not.toEqual(expect.arrayContaining(['DELETE']));
  });
});

describe('the back office player view (T55b)', () => {
  it('lists top-ups as entries of their own, newest first', async () => {
    const fresh = await newAccount();
    await spend(fresh, '400.00');
    await spend(fresh, '400.00');
    await topup(fresh, 'k-view');
    const cookie = await login(app, DEMO_VIEWER);
    const detail = await call(app, 'GET', `/v1/backoffice/players/${fresh}`, { cookie });
    expect(detail.status).toBe(200);
    expect((detail.body as Record<string, unknown>)['topups']).toEqual([
      { amount: '800.00', balanceAfter: '1000.00', createdAt: expect.any(String) as unknown },
    ]);
  });
});

describe('POST /v1/demo/players/{id}/topup access', () => {
  it('is refused for a player without a demo account, an unknown one, and without the provider key', async () => {
    await app.inject({
      method: 'POST',
      url: '/v1/demo/players',
      headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
      payload: JSON.stringify({
        players: [
          { playerId: 'sim-topup', displayName: 'Sim', openingBalance: '10.00', currency: 'USD' },
        ],
      }),
    });
    expect((await topup('sim-topup', 'k-sim')).status).toBe(404);
    expect((await topup('ghost', 'k-ghost')).status).toBe(404);
    expect((await topup('player1', 'k-nokey', null)).status).toBe(401);
  });
});

describe('POST /v1/demo/players/{id}/topup under load', () => {
  it('never double-credits or breaks reconciliation when top-ups race with bets', async () => {
    await spend('player5', '400.00');
    await spend('player5', '400.00');
    const bets = Array.from({ length: 6 }, () => spend('player5', '1.00').catch(() => undefined));
    const topups = Array.from({ length: 8 }, (_, index) =>
      topup('player5', `k-race-${String(index)}`),
    );
    const answers = await Promise.all(topups);
    await Promise.all(bets);
    expect(answers.filter((answer) => answer.body['outcome'] === 'TOPPED_UP')).toHaveLength(1);
    expect(await topupRows('player5')).toBe(1);
    expect(Number(await balanceOf('player5'))).toBeGreaterThanOrEqual(0);
  });
});
