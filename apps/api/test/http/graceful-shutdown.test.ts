import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { reserveRequest } from '../wallet/reserve-helpers';

// spec 005 CA-6: SIGTERM finishes the requests in flight before the process exits. A real
// process (`src/main.ts`) is started, a reserve is held behind a wallet row lock, SIGTERM is sent,
// and the held request must still be answered before a clean exit.
const db = useTestDatabase();
const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';
let child: ChildProcess | undefined;
let baseUrl = '';
let output = '';

async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  server.close();
  await once(server, 'close');
  return port;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(condition: () => Promise<boolean>, what: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}\n${output}`);
    await sleep(100);
  }
}

async function isReady(): Promise<boolean> {
  try {
    return (await fetch(`${baseUrl}/ready`)).status === 200;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  // The child runs `src/main.ts` against the COMPILED `contracts` (its package `main` is dist/). A
  // stale, git-ignored dist (built before the contracts changed) makes the API refuse the reserve
  // at its door, so it never waits on the wallet lock and the test times out far from the cause
  // (T47c/T52a merge, 2026-12-18). Rebuilding is incremental and takes a few seconds.
  execFileSync('pnpm', ['--filter', 'contracts', 'build'], { stdio: 'pipe' });
  await createPlayer(db.pool, 'gs-1', 10_000n);
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${String(port)}`;
  child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: db.url,
      HOST: '127.0.0.1',
      PORT: String(port),
      LOG_LEVEL: 'silent',
      PROVIDER_API_KEY: PROVIDER_KEY,
      SHUTDOWN_TIMEOUT_MS: '20000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await waitUntil(isReady, 'the API to be ready');
}, 60_000);

afterAll(() => {
  if (child && child.exitCode === null) child.kill('SIGKILL');
});

describe('spec 005 CA-6: graceful shutdown', () => {
  it('answers the request in flight, stops taking new ones, then exits 0', async () => {
    const lock = await db.pool.connect();
    try {
      await lock.query('BEGIN');
      await lock.query('SELECT 1 FROM wallets WHERE player_id = $1 FOR UPDATE', ['gs-1']);

      const request = reserveRequest({ playerId: 'gs-1' });
      const inFlight = fetch(`${baseUrl}/v1/wallet/reserve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
        body: JSON.stringify(request),
      });
      let answeredEarly: number | undefined;
      void inFlight.then((early) => (answeredEarly = early.status));
      await waitUntil(async () => {
        // The reserve was answered without waiting: say so, instead of timing out.
        expect(
          answeredEarly,
          `the reserve was answered ${String(answeredEarly)} before it waited\n${output}`,
        ).toBeUndefined();
        const { rows } = await db.pool.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%wallet_reserve%'`,
        );
        return rows.length > 0;
      }, 'the reserve to wait on the wallet lock');

      child?.kill('SIGTERM');
      await sleep(500);
      expect(child?.exitCode).toBeNull(); // still draining: the request is not answered yet
      await expect(fetch(`${baseUrl}/health`)).rejects.toThrow(); // no new connections

      await lock.query('COMMIT');
      const answer = await inFlight;
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({
        reserveId: request.reserveId,
        decision: 'ACCEPTED',
      });

      if (child?.exitCode === null) await once(child, 'exit');
      expect(child?.exitCode, output).toBe(0);
    } finally {
      lock.release();
    }
  }, 60_000);
});
