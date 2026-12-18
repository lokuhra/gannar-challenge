import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import type { Reconciliation } from 'contracts';
import type { Queryable } from '../../../api/src/reconciliation/reconciliation.service';

/** The slice of `pg` this helper uses (types of `pg` live in apps/api, not in this package). */
interface PgClient {
  connect: () => Promise<void>;
  query: (sql: string) => Promise<unknown>;
  end: () => Promise<void>;
}
interface PgPool extends Queryable {
  end: () => Promise<void>;
}
interface PgModule {
  Client: new (options: { connectionString: string }) => PgClient;
  Pool: new (options: { connectionString: string; max: number }) => PgPool;
}

// The real API runs as its own process (tsx, contracts from source) on a throwaway database of the
// dev PostgreSQL of `infra/dev`. `pg` is resolved from apps/api so the web package gains no dependency.
const API_DIR = path.resolve(import.meta.dirname, '../../../api');
const requireFromApi = createRequire(path.join(API_DIR, 'package.json'));
const pg = requireFromApi('pg') as PgModule;

export const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';
const ADMIN_URL =
  process.env['TEST_DATABASE_ADMIN_URL'] ??
  'postgres://gannar:gannar_dev@host.docker.internal:5440/postgres';
const STARTUP_TIMEOUT_MS = 60_000;

export interface RealApi {
  baseUrl: string;
  pool: PgPool;
  /** The API's own invariant check (ledger vs wallets, holds, exposure, negatives) over the whole database. */
  reconcile: () => Promise<Reconciliation>;
  stop: () => Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

async function admin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Decorator metadata (NestJS DI) needs tsc, not tsx/esbuild: build contracts and the API like the image does. */
function buildApi(): void {
  for (const filter of ['contracts', 'api']) {
    const built = spawnSync('pnpm', ['--filter', filter, 'build'], {
      cwd: API_DIR,
      encoding: 'utf8',
    });
    if (built.status !== 0)
      throw new Error(`build of ${filter} failed:\n${built.stdout}${built.stderr}`);
  }
}

function startApiProcess(env: Record<string, string>): ChildProcess {
  return spawn('node', ['dist/main.js'], {
    cwd: API_DIR,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitReady(baseUrl: string, child: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API exited early:\n${log()}`);
    try {
      if ((await fetch(`${baseUrl}/ready`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`API not ready in time:\n${log()}`);
}

export async function startRealApi(): Promise<RealApi> {
  buildApi();
  const name = `gannar_t_${randomBytes(6).toString('hex')}`;
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const databaseUrl = url.toString();
  await admin(`CREATE DATABASE ${name}`);
  const migrated = spawnSync('pnpm', ['exec', 'tsx', 'db/cli.ts', 'migrate'], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: databaseUrl, NODE_OPTIONS: '--conditions=source' },
    encoding: 'utf8',
  });
  if (migrated.status !== 0) {
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    throw new Error(`migration failed:\n${migrated.stdout}${migrated.stderr}`);
  }
  const port = await freePort();
  const child = startApiProcess({
    DATABASE_URL: databaseUrl,
    PROVIDER_API_KEY: PROVIDER_KEY,
    PORT: String(port),
    HOST: '127.0.0.1',
    LOG_LEVEL: 'silent',
    DB_POOL_MAX: '30',
  });
  let output = '';
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const baseUrl = `http://127.0.0.1:${String(port)}`;
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
  const stop = async (): Promise<void> => {
    child.kill('SIGTERM');
    await pool.end();
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  };
  try {
    await waitReady(baseUrl, child, () => output);
  } catch (error) {
    await stop();
    throw error;
  }
  const { ReconciliationService } =
    await import('../../../api/src/reconciliation/reconciliation.service');
  return {
    baseUrl,
    pool,
    reconcile: () => new ReconciliationService(pool).reconcile(),
    stop,
  };
}
