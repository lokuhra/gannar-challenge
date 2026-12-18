import { describe, expect, it } from 'vitest';
import { createPlayer, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

describe('wallets: a negative balance is impossible', () => {
  it('rejects a wallet created with a negative balance', async () => {
    await db.pool.query("INSERT INTO players (player_id, display_name) VALUES ('neg-1', 'n')");
    await expect(
      db.pool.query(
        "INSERT INTO wallets (player_id, currency, opening_balance, balance) VALUES ('neg-1', 'USD', 0, -1)",
      ),
    ).rejects.toMatchObject({
      code: PG.checkViolation,
      constraint: 'wallets_balance_non_negative',
    });
  });

  it('rejects a debit that would take the balance below zero and keeps the old value', async () => {
    await createPlayer(db.pool, 'neg-2', 500n);
    await expect(
      db.pool.query("UPDATE wallets SET balance = balance - 501 WHERE player_id = 'neg-2'"),
    ).rejects.toMatchObject({ code: PG.checkViolation });
    const { rows } = await db.pool.query<{ balance: string }>(
      "SELECT balance FROM wallets WHERE player_id = 'neg-2'",
    );
    expect(rows[0]?.balance).toBe('500');
  });

  it('rejects an opening balance above 12 integer digits (999999999999.99)', async () => {
    await db.pool.query("INSERT INTO players (player_id, display_name) VALUES ('big-1', 'b')");
    await expect(
      db.pool.query(
        "INSERT INTO wallets (player_id, currency, opening_balance, balance) VALUES ('big-1', 'USD', 100000000000000, 0)",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('wallets: held funds stay within the balance', () => {
  it('rejects held above balance', async () => {
    await createPlayer(db.pool, 'held-1', 1_000n);
    await expect(
      db.pool.query("UPDATE wallets SET held = 1001 WHERE player_id = 'held-1'"),
    ).rejects.toMatchObject({ code: PG.checkViolation, constraint: 'wallets_held_within_balance' });
  });

  it('rejects a negative hold', async () => {
    await createPlayer(db.pool, 'held-2', 1_000n);
    await expect(
      db.pool.query("UPDATE wallets SET held = -1 WHERE player_id = 'held-2'"),
    ).rejects.toMatchObject({ code: PG.checkViolation, constraint: 'wallets_held_non_negative' });
  });

  it('accepts held equal to balance (all funds reserved)', async () => {
    await createPlayer(db.pool, 'held-3', 1_000n);
    await db.pool.query("UPDATE wallets SET held = 1000 WHERE player_id = 'held-3'");
    const { rows } = await db.pool.query<{ held: string }>(
      "SELECT held FROM wallets WHERE player_id = 'held-3'",
    );
    expect(rows[0]?.held).toBe('1000');
  });

  it('rejects negative open exposure', async () => {
    await createPlayer(db.pool, 'exp-1', 1_000n);
    await expect(
      db.pool.query("UPDATE wallets SET exposure = -1 WHERE player_id = 'exp-1'"),
    ).rejects.toMatchObject({
      code: PG.checkViolation,
      constraint: 'wallets_exposure_non_negative',
    });
  });
});
