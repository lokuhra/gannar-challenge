import { Client } from 'pg';
import { ADMIN_URL, STALE_AFTER_SECONDS, TEST_DB_PREFIX } from './test-database';

/**
 * Runs once before the suite: drops leftover `gannar_t_*` databases of crashed or killed runs
 * (T09a), so they can never accumulate on the dev PostgreSQL. A database is stale when nobody is
 * connected to it and its name timestamp (`gannar_t_<epoch seconds>_<hex>`) is older than
 * STALE_AFTER_SECONDS; names without a timestamp (older helpers) only need no sessions. A run in
 * progress (another worktree, the web real-API tests) keeps its sessions, so it is never touched.
 */
export default async function dropStaleTestDatabases(): Promise<void> {
  const admin = new Client({ connectionString: ADMIN_URL, connectionTimeoutMillis: 30_000 });
  admin.on('error', () => undefined);
  await admin.connect();
  try {
    const { rows } = await admin.query<{ datname: string }>(
      `SELECT d.datname FROM pg_database d
        WHERE d.datname LIKE $1
          AND NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.datname = d.datname)`,
      [`${TEST_DB_PREFIX}%`],
    );
    const now = Math.floor(Date.now() / 1000);
    for (const { datname } of rows) {
      const stamp = /^gannar_t_(\d{10})_[0-9a-f]+$/.exec(datname)?.[1];
      if (stamp && now - Number(stamp) < STALE_AFTER_SECONDS) continue;
      await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
  } finally {
    await admin.end();
  }
}
