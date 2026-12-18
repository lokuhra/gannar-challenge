import { describe, expect, it } from 'vitest';
import { enumValues, HASH_A, HASH_B, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

const INSERT_OPERATION = `INSERT INTO operations (operation, reserve_id, payload_hash, http_status, response)
                          VALUES ($1, $2, $3, 200, '{"ok": true}')`;

describe('operations: one row per (operation, reserveId)', () => {
  it('rejects a duplicate operation key', async () => {
    await db.pool.query(INSERT_OPERATION, ['DEBIT', 'op-1', HASH_A]);
    await expect(db.pool.query(INSERT_OPERATION, ['DEBIT', 'op-1', HASH_B])).rejects.toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'operations_pkey',
    });
  });

  it('lets ON CONFLICT DO NOTHING detect the duplicate without an error', async () => {
    await db.pool.query(INSERT_OPERATION, ['SETTLE', 'op-2', HASH_A]);
    const second = await db.pool.query(`${INSERT_OPERATION} ON CONFLICT DO NOTHING`, [
      'SETTLE',
      'op-2',
      HASH_A,
    ]);
    expect(second.rowCount).toBe(0);
  });

  it('allows the other operations of the same bet', async () => {
    for (const operation of ['RESERVE', 'DEBIT', 'SETTLE', 'CANCEL']) {
      await db.pool.query(INSERT_OPERATION, [operation, 'op-3', HASH_A]);
    }
    const { rows } = await db.pool.query<{ count: string }>(
      "SELECT count(*) AS count FROM operations WHERE reserve_id = 'op-3'",
    );
    expect(rows[0]?.count).toBe('4');
  });

  it('has the operation kinds RESERVE, DEBIT, SETTLE, CANCEL', async () => {
    expect(await enumValues(db.pool, 'operation_kind')).toEqual([
      'RESERVE',
      'DEBIT',
      'SETTLE',
      'CANCEL',
    ]);
  });

  it('rejects a payload hash that is not 32 bytes', async () => {
    await expect(
      db.pool.query(INSERT_OPERATION, ['DEBIT', 'op-4', Buffer.alloc(16)]),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('operations: the stored response is write-once', () => {
  it('lets a pending row receive its response once', async () => {
    await db.pool.query(
      "INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ('DEBIT', 'op-5', $1)",
      [HASH_A],
    );
    await db.pool.query(
      `UPDATE operations SET http_status = 200, response = '{"a": 1}' WHERE reserve_id = 'op-5'`,
    );
    await expect(
      db.pool.query(`UPDATE operations SET response = '{"a": 2}' WHERE reserve_id = 'op-5'`),
    ).rejects.toMatchObject({ code: PG.raiseException });
  });

  it('rejects changing the key or the payload hash', async () => {
    await db.pool.query(INSERT_OPERATION, ['CANCEL', 'op-6', HASH_A]);
    await expect(
      db.pool.query("UPDATE operations SET payload_hash = $1 WHERE reserve_id = 'op-6'", [HASH_B]),
    ).rejects.toMatchObject({ code: PG.raiseException });
    await expect(
      db.pool.query("UPDATE operations SET reserve_id = 'op-7' WHERE reserve_id = 'op-6'"),
    ).rejects.toMatchObject({ code: PG.raiseException });
  });

  it('rejects DELETE', async () => {
    await expect(
      db.pool.query("DELETE FROM operations WHERE reserve_id = 'op-6'"),
    ).rejects.toMatchObject({ code: PG.raiseException });
  });

  it('requires status and response together', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO operations (operation, reserve_id, payload_hash, http_status) VALUES ('DEBIT', 'op-8', $1, 200)",
        [HASH_A],
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});
