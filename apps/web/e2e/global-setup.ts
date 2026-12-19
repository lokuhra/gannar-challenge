import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { API_PORT, API_URL, DB_NAME_FILE, PROVIDER_KEY, WEB_PORT, WEB_URL } from './env';

interface PgClient {
  connect: () => Promise<void>;
  query: (sql: string) => Promise<unknown>;
  end: () => Promise<void>;
}
interface PgModule {
  Client: new (options: { connectionString: string }) => PgClient;
}

const WEB_DIR = path.resolve(__dirname, '..');
const API_DIR = path.resolve(WEB_DIR, '../api');
const pg = createRequire(path.join(API_DIR, 'package.json'))('pg') as PgModule;
const ADMIN_URL =
  process.env['TEST_DATABASE_ADMIN_URL'] ??
  'postgres://gannar:gannar_dev@host.docker.internal:5440/postgres';
const READY_TIMEOUT_MS = 90_000;
/** `e2e-<worker>-<n>`: ten worker processes of one hundred accounts each (see `loginAsNewPlayer` in support.ts). */
const E2E_ACCOUNTS_SQL = `
  INSERT INTO players (player_id, display_name, profile, password_hash)
  SELECT 'e2e-' || w || '-' || n, 'E2E ' || w || '-' || n, 'casual',
         (SELECT password_hash FROM players WHERE player_id = 'player1')
    FROM generate_series(0, 9) w, generate_series(0, 99) n;
  INSERT INTO wallets (player_id, currency, opening_balance, balance)
  SELECT player_id, 'USD', 100000, 100000 FROM players WHERE player_id LIKE 'e2e-%';`;

async function admin(sql: string, url: string = ADMIN_URL): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

function run(cwd: string, args: string[], env: Record<string, string> = {}): void {
  const result = spawnSync('pnpm', args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`pnpm ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
  }
}

async function waitFor(url: string, child: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${url}: process exited early\n${log()}`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`${url} not ready in time\n${log()}`);
}

function start(
  cwd: string,
  args: string[],
  env: Record<string, string>,
): [ChildProcess, () => string] {
  const child = spawn('node', args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  return [child, () => output.slice(-4000)];
}

async function createDatabase(): Promise<{ name: string; url: string }> {
  const name = `gannar_e2e_${randomBytes(5).toString('hex')}`;
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  await admin(`CREATE DATABASE ${name}`);
  writeFileSync(path.join(WEB_DIR, DB_NAME_FILE), name);
  run(API_DIR, ['exec', 'tsx', 'db/cli.ts', 'migrate'], {
    DATABASE_URL: url.toString(),
    NODE_OPTIONS: '--conditions=source',
  });
  // Accounts of the tests: every test logs in as its own copy of player1 (same demo password), so the
  // balances of one test never leak into another (T55). The migration seeds only player1..player5.
  await admin(E2E_ACCOUNTS_SQL, url.toString());
  return { name, url: url.toString() };
}

/** Starts the real API (own database) and the production build of the web app, like the deployed stack. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  // E2E_REUSE_BUILD=1 builds nothing: shards run side by side on one tree, so none may rewrite what another loads
  const build = process.env['E2E_REUSE_BUILD'] !== '1';
  if (build) {
    for (const filter of ['contracts', 'api']) run(API_DIR, ['--filter', filter, 'build']);
  }
  // `next start` is production: the demo player cookie needs its signing secret (D913).
  const webEnv = {
    API_BASE_URL: API_URL,
    PROVIDER_API_KEY: PROVIDER_KEY,
    DEMO_SESSION_SECRET: randomBytes(32).toString('hex'),
    PLAYER_JWT_SECRET: randomBytes(32).toString('hex'),
  };
  if (build) run(WEB_DIR, ['exec', 'next', 'build'], webEnv);
  const db = await createDatabase();
  const children: ChildProcess[] = [];
  const stop = async (): Promise<void> => {
    for (const child of children) child.kill('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 500));
    await admin(`DROP DATABASE IF EXISTS ${db.name} WITH (FORCE)`);
    rmSync(path.join(WEB_DIR, DB_NAME_FILE), { force: true });
  };
  try {
    const [api, apiLog] = start(API_DIR, ['dist/main.js'], {
      DATABASE_URL: db.url,
      PROVIDER_API_KEY: PROVIDER_KEY,
      PORT: String(API_PORT),
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DB_POOL_MAX: '30',
    });
    children.push(api);
    await waitFor(`${API_URL}/ready`, api, apiLog);
    const [web, webLog] = start(
      WEB_DIR,
      ['node_modules/next/dist/bin/next', 'start', '-p', String(WEB_PORT), '-H', '127.0.0.1'],
      webEnv,
    );
    children.push(web);
    await waitFor(`${WEB_URL}/backoffice/login`, web, webLog);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}
