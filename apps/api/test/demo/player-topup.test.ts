import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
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

let eventCounter = 0;
/** One accepted and debited bet: the stake leaves the balance for good (nothing settles it here). */
async function spend(playerId: string, stake: string): Promise<void> {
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
        'SELECT count(*)::text AS n FROM wallet_topups WHERE player_id = $1',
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
