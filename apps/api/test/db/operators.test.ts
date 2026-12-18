import { describe, expect, it } from 'vitest';
import { seedOperators } from '../../db/seed-operators';
import { HASH_A, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

// Shape-valid argon2id strings; tests never need a real hash.
const VIEWER_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$dmlld2VyaGFzaA';
const OPERATOR_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$b3BlcmF0b3JoYXNo';

const ENV = {
  OPERATOR_VIEWER_PASSWORD_HASH: VIEWER_HASH,
  OPERATOR_OPERATOR_PASSWORD_HASH: OPERATOR_HASH,
};

async function operators(): Promise<{ username: string; role: string; password_hash: string }[]> {
  const { rows } = await db.pool.query<{ username: string; role: string; password_hash: string }>(
    'SELECT username, role, password_hash FROM operators ORDER BY username',
  );
  return rows;
}

describe('operator seed (hashes from env, never committed)', () => {
  it('creates the viewer and operator accounts with their roles', async () => {
    await seedOperators(db.pool, ENV);
    expect(await operators()).toEqual([
      { username: 'operator', role: 'operator', password_hash: OPERATOR_HASH },
      { username: 'viewer', role: 'viewer', password_hash: VIEWER_HASH },
    ]);
  });

  it('is idempotent and rotates hashes on re-run', async () => {
    const rotated = VIEWER_HASH.replace('dmlld2VyaGFzaA', 'cm90YXRlZA');
    await seedOperators(db.pool, { ...ENV, OPERATOR_VIEWER_PASSWORD_HASH: rotated });
    const rows = await operators();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.username === 'viewer')?.password_hash).toBe(rotated);
  });

  it('refuses a missing or non-argon2id hash', async () => {
    await expect(
      seedOperators(db.pool, { OPERATOR_VIEWER_PASSWORD_HASH: VIEWER_HASH }),
    ).rejects.toThrow(/OPERATOR_OPERATOR_PASSWORD_HASH/);
    await expect(
      seedOperators(db.pool, { ...ENV, OPERATOR_VIEWER_PASSWORD_HASH: 'plain-password' }),
    ).rejects.toThrow(/OPERATOR_VIEWER_PASSWORD_HASH/);
  });

  it('is backed by a database check on the hash format', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO operators (username, role, password_hash) VALUES ('mallory', 'operator', 'plain')",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('sessions', () => {
  it('stores only a 32-byte token hash and requires expiry after creation', async () => {
    await db.pool.query(
      "INSERT INTO sessions (token_hash, username, expires_at) VALUES ($1, 'viewer', now() + interval '8 hours')",
      [HASH_A],
    );
    await expect(
      db.pool.query(
        "INSERT INTO sessions (token_hash, username, expires_at) VALUES ($1, 'viewer', now() + interval '1 hour')",
        [Buffer.alloc(8)],
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
    await expect(
      db.pool.query(
        "INSERT INTO sessions (token_hash, username, expires_at) VALUES ($1, 'viewer', now() - interval '1 hour')",
        [Buffer.alloc(32, 9)],
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});
