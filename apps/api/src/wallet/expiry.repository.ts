import type { Pool, PoolClient } from 'pg';

/** Arbitrary key of the advisory lock that lets one replica expire at a time (T97, D159). */
const EXPIRER_LOCK_KEY = 4_071_219;

/** The two expiry statements; each call is one transaction that never waits on a wallet. */
export interface ExpiryBatches {
  /**
   * Expires up to `batchSize` reserved bets past their hold TTL (spec 003 "Expiry"): ledger
   * RELEASE, exposure and event liability released, state EXPIRED. Rows locked by an operation or
   * another job instance are skipped (`FOR UPDATE SKIP LOCKED`). Returns how many were expired.
   */
  expireHolds(batchSize: number): Promise<number>;
  /** Moves parked events older than `maxAgeSeconds` to dead letters (INBOX_EXPIRED). */
  expireInbox(maxAgeSeconds: number, batchSize: number): Promise<number>;
}

function batchesOn(connection: Pool | PoolClient): ExpiryBatches {
  return {
    async expireHolds(batchSize) {
      const { rows } = await connection.query<{ expired: number }>(
        'SELECT wallet_expire_holds($1) AS expired',
        [batchSize],
      );
      return rows[0]?.expired ?? 0;
    },
    async expireInbox(maxAgeSeconds, batchSize) {
      const { rows } = await connection.query<{ expired: number }>(
        'SELECT wallet_expire_inbox($1, $2) AS expired',
        [maxAgeSeconds, batchSize],
      );
      return rows[0]?.expired ?? 0;
    },
  };
}

/** SQL access of the expiry job. */
export class ExpiryRepository implements ExpiryBatches {
  constructor(private readonly pool: Pool) {}

  expireHolds(batchSize: number): Promise<number> {
    return batchesOn(this.pool).expireHolds(batchSize);
  }

  expireInbox(maxAgeSeconds: number, batchSize: number): Promise<number> {
    return batchesOn(this.pool).expireInbox(maxAgeSeconds, batchSize);
  }

  /**
   * Runs `work` as the only expirer of the deployment: a session advisory lock taken without
   * waiting, on the connection the batches run on. Returns `undefined`, without running it, when
   * another replica holds the lock. A dead replica's session ends and frees the lock; a hung one is
   * ended by PostgreSQL after `idleTimeoutMs` without a statement (`idle_session_timeout`).
   */
  async runAsExpirer<T>(
    idleTimeoutMs: number,
    work: (batches: ExpiryBatches) => Promise<T>,
  ): Promise<T | undefined> {
    const client = await this.pool.connect();
    // A checked-out client has no pool listener: a terminated session must not crash the process.
    const ignore = (): undefined => undefined;
    client.on('error', ignore);
    let isReusable = false;
    try {
      const { rows } = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [EXPIRER_LOCK_KEY],
      );
      if (rows[0]?.locked !== true) {
        isReusable = true;
        return undefined;
      }
      await client.query("SELECT set_config('idle_session_timeout', $1, false)", [
        String(idleTimeoutMs),
      ]);
      const result = await work(batchesOn(client));
      await client.query('RESET idle_session_timeout');
      await client.query('SELECT pg_advisory_unlock($1)', [EXPIRER_LOCK_KEY]);
      isReusable = true;
      return result;
    } finally {
      // After a failure the connection is destroyed, which also frees the lock. A destroyed client
      // keeps the listener, so a late error of its dead socket stays handled.
      if (isReusable) client.off('error', ignore);
      client.release(!isReusable);
    }
  }
}
