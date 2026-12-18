import type { Pool } from 'pg';

/** SQL access of the expiry job: each call is one transaction that never waits on a wallet. */
export class ExpiryRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * Expires up to `batchSize` reserved bets past their hold TTL (spec 003 "Expiry"): ledger
   * RELEASE, exposure and event liability released, state EXPIRED. Rows locked by an operation or
   * another job instance are skipped (`FOR UPDATE SKIP LOCKED`). Returns how many were expired.
   */
  async expireHolds(batchSize: number): Promise<number> {
    const { rows } = await this.pool.query<{ expired: number }>(
      'SELECT wallet_expire_holds($1) AS expired',
      [batchSize],
    );
    return rows[0]?.expired ?? 0;
  }

  /** Moves parked events older than `maxAgeSeconds` to dead letters (INBOX_EXPIRED). */
  async expireInbox(maxAgeSeconds: number, batchSize: number): Promise<number> {
    const { rows } = await this.pool.query<{ expired: number }>(
      'SELECT wallet_expire_inbox($1, $2) AS expired',
      [maxAgeSeconds, batchSize],
    );
    return rows[0]?.expired ?? 0;
  }
}
