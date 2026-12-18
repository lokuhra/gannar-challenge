import type { OperatorRole } from 'contracts';
import type { Pool } from 'pg';

export interface StoredOperator {
  readonly username: string;
  readonly role: OperatorRole;
  readonly passwordHash: string;
}

export interface SessionOperator {
  readonly username: string;
  readonly role: OperatorRole;
}

/** Operators and their sessions (T03 schema: only the SHA-256 of a session token is stored). */
export class SessionRepository {
  constructor(private readonly pool: Pool) {}

  async findOperator(username: string): Promise<StoredOperator | undefined> {
    const { rows } = await this.pool.query<{
      username: string;
      role: OperatorRole;
      password_hash: string;
    }>('SELECT username, role, password_hash FROM operators WHERE username = $1', [username]);
    const row = rows[0];
    return row
      ? { username: row.username, role: row.role, passwordHash: row.password_hash }
      : undefined;
  }

  async createSession(tokenHash: Buffer, username: string, ttlSeconds: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (token_hash, username, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3))`,
      [tokenHash, username, ttlSeconds],
    );
  }

  /** The operator of a live session; the role is read now, so a role change applies at once. */
  async findLiveSession(tokenHash: Buffer): Promise<SessionOperator | undefined> {
    const { rows } = await this.pool.query<SessionOperator>(
      `SELECT o.username, o.role FROM sessions s JOIN operators o ON o.username = s.username
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [tokenHash],
    );
    return rows[0];
  }

  async revokeSession(tokenHash: Buffer): Promise<void> {
    await this.pool.query(
      'UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [tokenHash],
    );
  }
}
