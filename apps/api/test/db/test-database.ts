import { randomBytes } from 'node:crypto';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { migrate } from '../../db/migrate';

/**
 * Admin connection to the dev PostgreSQL of `infra/dev` (host port 5440). From the toolchain
 * container the host is `host.docker.internal`. Development credentials only.
 */
const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  'postgres://gannar:gannar_dev@host.docker.internal:5440/postgres';

const SETUP_TIMEOUT_MS = 60_000;

export interface TestDatabase {
  readonly pool: Pool;
  readonly url: string;
}

function databaseUrl(name: string): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

async function runAdmin(sql: string): Promise<void> {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
}

/**
 * Gives the calling test file its own freshly migrated database (created in `beforeAll`,
 * dropped in `afterAll`), so files never share state and can run in parallel.
 */
export function useTestDatabase(): TestDatabase {
  const name = `gannar_t_${randomBytes(6).toString('hex')}`;
  const url = databaseUrl(name);
  let pool: Pool | undefined;

  beforeAll(async () => {
    await runAdmin(`CREATE DATABASE ${name}`);
    await migrate(url);
    pool = new Pool({ connectionString: url, max: 10 });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await runAdmin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }, SETUP_TIMEOUT_MS);

  return {
    url,
    get pool(): Pool {
      if (!pool) throw new Error('test database not ready');
      return pool;
    },
  };
}
