import type { Pool } from 'pg';
import { z } from 'zod';

const ARGON2ID_HASH = z.string().startsWith('$argon2id$', 'must be an argon2id hash');

const environmentSchema = z.object({
  OPERATOR_VIEWER_PASSWORD_HASH: ARGON2ID_HASH,
  OPERATOR_OPERATOR_PASSWORD_HASH: ARGON2ID_HASH,
});

const UPSERT_OPERATOR = `INSERT INTO operators (username, role, password_hash) VALUES ($1, $2, $3)
  ON CONFLICT (username) DO UPDATE
  SET role = EXCLUDED.role, password_hash = EXCLUDED.password_hash, updated_at = now()`;

/**
 * Creates (or rotates) the two back-office accounts, `viewer` and `operator` (spec 004). Their
 * argon2id hashes come only from the environment, so no credential is ever committed.
 */
export async function seedOperators(
  pool: Pool,
  environment: Record<string, string | undefined>,
): Promise<void> {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Cannot seed operators: ${problems}`);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(UPSERT_OPERATOR, [
      'viewer',
      'viewer',
      parsed.data.OPERATOR_VIEWER_PASSWORD_HASH,
    ]);
    await client.query(UPSERT_OPERATOR, [
      'operator',
      'operator',
      parsed.data.OPERATOR_OPERATOR_PASSWORD_HASH,
    ]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
