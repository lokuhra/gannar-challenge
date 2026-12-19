import { describe, expect, it } from 'vitest';
import { enumValues, HASH_A, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

const PARK = `INSERT INTO inbox_events (operation, reserve_id, payload, payload_hash)
              VALUES ($1, $2, '{}', $3)`;

describe('inbox_events (parked debit/settle)', () => {
  it('keeps one parked event per (operation, reserveId)', async () => {
    await db.pool.query(PARK, ['SETTLE', 'in-1', HASH_A]);
    await expect(db.pool.query(PARK, ['SETTLE', 'in-1', HASH_A])).rejects.toMatchObject({
      code: PG.uniqueViolation,
    });
    await db.pool.query(PARK, ['DEBIT', 'in-1', HASH_A]);
  });

  it('only parks DEBIT and SETTLE', async () => {
    await expect(db.pool.query(PARK, ['RESERVE', 'in-2', HASH_A])).rejects.toMatchObject({
      code: PG.checkViolation,
    });
    await expect(db.pool.query(PARK, ['CANCEL', 'in-2', HASH_A])).rejects.toMatchObject({
      code: PG.checkViolation,
    });
  });
});

describe('tombstones (cancel before reserve)', () => {
  it('keeps one tombstone per reserveId', async () => {
    const insert =
      "INSERT INTO tombstones (reserve_id, payload, payload_hash) VALUES ('tb-1', '{}', $1)";
    await db.pool.query(insert, [HASH_A]);
    await expect(db.pool.query(insert, [HASH_A])).rejects.toMatchObject({
      code: PG.uniqueViolation,
    });
  });
});

describe('dead_letters', () => {
  // INVALID_EVENT added by T05 (D105): a parked event that does not fit its bet.
  // REFUSED_RESULT added by T45 (D150): a settle the wallet refused, kept for the review.
  it('has the reasons RESERVE_REJECTED, INBOX_EXPIRED, INVALID_EVENT and REFUSED_RESULT', async () => {
    expect(await enumValues(db.pool, 'dead_letter_reason')).toEqual([
      'RESERVE_REJECTED',
      'INBOX_EXPIRED',
      'INVALID_EVENT',
      'REFUSED_RESULT',
    ]);
  });

  it('stores a parked settle moved there because its reserve was rejected', async () => {
    await db.pool.query(
      `INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
       VALUES ('SETTLE', 'dl-1', '{"result": "WON"}', $1, 'RESERVE_REJECTED', now())`,
      [HASH_A],
    );
    const { rows } = await db.pool.query<{ reason: string }>(
      "SELECT reason FROM dead_letters WHERE reserve_id = 'dl-1'",
    );
    expect(rows[0]?.reason).toBe('RESERVE_REJECTED');
  });

  it('rejects an unknown reason', async () => {
    await expect(
      db.pool.query(
        `INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
         VALUES ('DEBIT', 'dl-2', '{}', $1, 'WHATEVER', now())`,
        [HASH_A],
      ),
    ).rejects.toMatchObject({ code: PG.invalidTextRepresentation });
  });
});
