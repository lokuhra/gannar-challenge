// Docker and SQL access to the T14 multi-replica stack for the crash test (T15). Host Node, no
// dependencies: `docker compose` for kills/restarts, `psql` inside the Postgres container for the
// wallet-side facts, `fetch` for HTTP. Asynchronous on purpose: the provider keeps sending while a
// container is being killed or started.
import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..', '..');

export const COMPOSE_FILE = path.join(root, 'infra', 'dev', 'docker-compose.stack.yml');
export const API_SERVICES = ['api-1', 'api-2', 'api-3'] as const;
export const REPLICA_URLS = [
  'http://127.0.0.1:3001',
  'http://127.0.0.1:3002',
  'http://127.0.0.1:3003',
];

export async function compose(args: readonly string[], timeoutMs = 600_000): Promise<string> {
  const { stdout } = await run('docker', ['compose', '-f', COMPOSE_FILE, ...args], {
    maxBuffer: 256 * 1024 * 1024,
    timeout: timeoutMs,
    windowsHide: true,
  });
  return stdout;
}

/** SIGKILL: no graceful shutdown, in-flight requests and transactions die where they are. */
export async function killServices(services: readonly string[]): Promise<void> {
  await compose(['kill', '-s', 'SIGKILL', ...services]);
}

export async function startServices(services: readonly string[]): Promise<void> {
  await compose(['start', ...services]);
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Waits until every URL answers `GET /ready` with 200. */
export async function waitReady(urls: readonly string[], timeoutMs = 180_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (const url of urls) {
    for (;;) {
      const status = await fetch(`${url}/ready`, { signal: AbortSignal.timeout(2_000) }).then(
        (response) => response.status,
        () => 0,
      );
      if (status === 200) break;
      if (Date.now() > deadline) throw new Error(`${url}/ready never answered 200`);
      await sleep(500);
    }
  }
}

/** Runs one SQL statement that returns a single json value (psql -At) and parses it. */
export async function sqlJson<T>(statement: string): Promise<T> {
  const output = await compose(
    [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'gannar',
      '-d',
      'gannar',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
      '-c',
      statement,
    ],
    120_000,
  );
  return JSON.parse(output.trim()) as T;
}

/** Runs a SQL file inside the Postgres container (used to apply the naive variant). */
export function sqlFile(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'docker',
      [
        'compose',
        '-f',
        COMPOSE_FILE,
        'exec',
        '-T',
        'postgres',
        'psql',
        '-U',
        'gannar',
        '-d',
        'gannar',
        '-v',
        'ON_ERROR_STOP=1',
        '-q',
        '-f',
        '-',
      ],
      { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true },
    );
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`psql -f ${file} exited ${String(code)}`));
    });
    child.stdin.end(readFileSync(file, 'utf8'));
  });
}
