// Smoke test of the production compose (T19, specs/005 CA-1): validates the file, builds and starts the stack
// with throwaway secrets, checks the edge routing, the isolation labels, the sticky simulator route and a
// reserve round trip through Caddy, then removes everything it created.
// Usage: node scripts/smoke-prod.ts --compose infra/prod/docker-compose.yml [--keep] [--no-build]
// Runs on the host Node (no dependencies). Docker only; the JS toolchain stays in the containers.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const composeFlag = args.indexOf('--compose');
const composeFile = composeFlag >= 0 ? args[composeFlag + 1] : undefined;
const keep = args.includes('--keep');
const noBuild = args.includes('--no-build');
if (!composeFile) {
  console.error('Usage: node scripts/smoke-prod.ts --compose <file> [--keep] [--no-build]');
  process.exit(2);
}

const PROJECT = 'gannar-challenge';
const HTTP_PORT = '18580';
// Two hostnames on the one edge (T41a, D914): Caddy and the app route by Host; the smoke sends it itself.
const PLAY_HOST = 'play.smoke.test';
const BACKOFFICE_HOST = 'backoffice.smoke.test';
const workdir = mkdtempSync(path.join(tmpdir(), 'gannar-smoke-'));
const envFile = path.join(workdir, 'smoke.env');
const providerKey = randomBytes(24).toString('hex');
writeFileSync(
  envFile,
  [
    `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`,
    `APP_DB_PASSWORD=${randomBytes(18).toString('hex')}`,
    `BACKOFFICE_DB_PASSWORD=${randomBytes(18).toString('hex')}`,
    `DEMO_RESULT_SECRET=${randomBytes(18).toString('hex')}`,
    `DEMO_SESSION_SECRET=${randomBytes(24).toString('hex')}`,
    `PLAYER_JWT_SECRET=${randomBytes(24).toString('hex')}`,
    `PROVIDER_API_KEY=${providerKey}`,
    `GANNAR_HTTP_PORT=${HTTP_PORT}`,
    `PLAY_HOST=${PLAY_HOST}`,
    `BACKOFFICE_HOST=${BACKOFFICE_HOST}`,
    '',
  ].join('\n'),
);

const compose = (...rest: string[]): SpawnSyncReturns<string> =>
  spawnSync('docker', ['compose', '-f', composeFile, '--env-file', envFile, ...rest], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

let failures = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -> ${detail}`}`);
  if (!ok) failures += 1;
};
interface GetInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** The Host header to send; the player host unless stated (fetch cannot set Host, so node:http does it). */
  host?: string;
}

/** One request to the edge on the loopback port with an explicit Host header; redirects are not followed. */
const get = (route: string, init: GetInit = {}): Promise<Response> =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: Number(HTTP_PORT),
        path: route,
        method: init.method ?? 'GET',
        headers: { ...init.headers, host: init.host ?? PLAY_HOST },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            for (const item of Array.isArray(value) ? value : [value]) {
              if (item !== undefined) headers.append(name, item);
            }
          }
          const status = res.statusCode ?? 0;
          const noBody = status === 204 || status === 304;
          resolve(new Response(noBody ? null : Buffer.concat(chunks), { status, headers }));
        });
      },
    );
    req.on('error', reject);
    req.end(init.body);
  });

interface ComposeModel {
  name: string;
  services: Record<string, unknown>;
  networks: Record<string, { labels?: Record<string, string> }>;
  volumes: Record<string, { labels?: Record<string, string> }>;
}

/** Static checks on the resolved model; false when the file is unusable. */
function checkModel(): boolean {
  const config = compose('config', '--format', 'json');
  check('docker compose config is valid', config.status === 0, config.stderr.trim());
  if (config.status !== 0) return false;
  const model = JSON.parse(config.stdout) as ComposeModel;
  check(`project name is ${PROJECT}`, model.name === PROJECT, model.name);
  const names = Object.keys(model.services);
  check(
    'three api replicas and two web replicas',
    ['api-1', 'api-2', 'api-3', 'web-1', 'web-2'].every((n) => names.includes(n)),
    names.join(','),
  );
  const unlabeled = [
    ...Object.entries(model.networks).filter(([, v]) => v.labels?.gannar !== '1'),
    ...Object.entries(model.volumes).filter(([, v]) => v.labels?.gannar !== '1'),
  ].map(([k]) => k);
  check(
    'every network and volume carries the label gannar=1',
    unlabeled.length === 0,
    unlabeled.join(','),
  );
  return true;
}

function bringUp(): boolean {
  const up = compose(
    'up',
    '-d',
    ...(noBuild ? [] : ['--build']),
    '--wait',
    '--wait-timeout',
    '240',
  );
  check(
    'stack reaches healthy (up --wait)',
    up.status === 0,
    `${up.stdout}${up.stderr}`.slice(-1500),
  );
  return up.status === 0;
}

async function checkEdge(): Promise<void> {
  check('GET /health through Caddy is 200', (await get('/health')).status === 200);
  check('GET /ready through Caddy is 200', (await get('/ready')).status === 200);
  check('GET / serves the web app', (await get('/')).status < 400);
  check('GET /metrics is not public', (await get('/metrics')).status === 404);
}

/** The player pages and the site icons: served on the play host, pages refused on the back office (T41f). */
async function checkPlayerRoutes(): Promise<void> {
  const bo = { host: BACKOFFICE_HOST };
  for (const route of [
    '/bets',
    '/live',
    '/upcoming',
    '/match/M-smoke',
    '/responsible-gaming',
    '/icon.svg',
    '/apple-icon.png',
  ]) {
    const onPlay = await get(route);
    check(`play host: ${route} is 200`, onPlay.status === 200, String(onPlay.status));
    const onBackoffice = await get(route, bo);
    const expected = route.includes('.') ? 200 : 404;
    check(
      `back office host: ${route} is ${String(expected)}`,
      onBackoffice.status === expected,
      String(onBackoffice.status),
    );
  }
}

/** Two hostnames (T41a, D914): each serves only its own routes, the other answers a bare 404 (no redirect). */
async function checkHosts(): Promise<void> {
  for (const route of [
    '/backoffice',
    '/backoffice/login',
    '/api/backoffice/rules',
    '/api/simulation',
  ]) {
    const response = await get(route);
    check(`play host: ${route} is 404`, response.status === 404, String(response.status));
    check(
      `play host: ${route} does not redirect`,
      response.headers.get('location') === null,
      response.headers.get('location') ?? '',
    );
  }
  for (const route of [
    '/v1/backoffice/auth/login',
    '/v1/backoffice/stream',
    '/v1/backoffice/rules',
  ]) {
    const response = await get(route);
    check(`play host: ${route} is 404`, response.status === 404, String(response.status));
  }
  await checkOversizedBodies();
  await checkBackofficeHost();
}

/** A body above 64 KiB is refused at the edge and does not mark a web replica as failed. */
async function checkOversizedBodies(): Promise<void> {
  // Three of them for two web replicas: refusing a body must not mark a replica as failed.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const oversized = await get('/api/player/login', {
      method: 'POST',
      body: 'x'.repeat(64 * 1024 + 1),
      headers: { 'content-type': 'application/json' },
    });
    check(
      `play host: a body above 64KiB is 413 (${String(attempt)})`,
      oversized.status === 413,
      String(oversized.status),
    );
  }
  const after = await get('/bets');
  check('play host: the web pool serves after them', after.status === 200, String(after.status));
}

/** The back office host serves only its own routes; unknown and loopback hosts answer only the probes. */
async function checkBackofficeHost(): Promise<void> {
  const bo = { host: BACKOFFICE_HOST };
  const post = { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } };
  for (const route of [
    '/',
    '/api/demo/match',
    '/api/player/login',
    '/api/wallet/bet',
    '/v1/wallet/reserve',
  ]) {
    const response = await get(route, { ...bo, ...(route === '/' ? {} : post) });
    const expected = route === '/' ? 307 : 404;
    check(
      `back office host: ${route} is ${String(expected)}`,
      response.status === expected,
      String(response.status),
    );
  }
  const root = await get('/', bo);
  check(
    'back office host: / redirects to /backoffice',
    (root.headers.get('location') ?? '').endsWith('/backoffice'),
    root.headers.get('location') ?? '',
  );
  check('back office host: /health is 200', (await get('/health', bo)).status === 200);
  check('back office host: /ready is 200', (await get('/ready', bo)).status === 200);
  check(
    'back office host: /backoffice/login serves the app',
    (await get('/backoffice/login', bo)).status === 200,
  );
  check(
    'back office host: /api/simulation reaches the app (not 404)',
    (await get('/api/simulation', bo)).status !== 404,
  );
  check('back office host: /metrics is 404', (await get('/metrics', bo)).status === 404);
  const player = await get('/');
  check('play host: / serves the player front', player.status === 200, String(player.status));
  // Unknown Host (public side) does not serve the app; the loopback Host (deploy.sh) answers only the probes.
  for (const host of ['evil.example.com', 'play.smoke.test.evil.com']) {
    check(`unknown host ${host}: / is 404`, (await get('/', { host })).status === 404);
    check(`unknown host ${host}: /health is 404`, (await get('/health', { host })).status === 404);
  }
  const local = { host: `127.0.0.1:${HTTP_PORT}` };
  check('loopback host: /health is 200', (await get('/health', local)).status === 200);
  check('loopback host: /ready is 200', (await get('/ready', local)).status === 200);
  check('loopback host: / is 404 (the app is not served)', (await get('/', local)).status === 404);
}

/** Creates a player and reserves twice with the same id through the load balancer (replay, hold once). */
async function checkReserve(): Promise<void> {
  const headers = { 'content-type': 'application/json', 'x-provider-key': providerKey };
  const suffix = randomBytes(4).toString('hex');
  const playerId = `SMOKE-${suffix}`;
  const created = await get('/v1/demo/players', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      players: [{ playerId, displayName: 'Smoke', openingBalance: '100.00', currency: 'USD' }],
    }),
  });
  check('POST /v1/demo/players is 201', created.status === 201, String(created.status));
  const body = JSON.stringify({
    reserveId: `R-SMOKE-${suffix}`,
    playerId,
    currency: 'USD',
    stake: '5.00',
    potentialPayout: '11.50',
    selections: [{ eventId: 'E-1', market: 'Match winner', odds: '2.30', isLive: false }],
  });
  const first = await get('/v1/wallet/reserve', { method: 'POST', headers, body });
  const second = await get('/v1/wallet/reserve', { method: 'POST', headers, body });
  check('reserve answers 200', first.status === 200, String(first.status));
  const a = (await first.json()) as { decisionId?: string };
  const b = (await second.json()) as { decisionId?: string; idempotentReplay?: boolean };
  check(
    'replayed reserve returns the stored decision',
    a.decisionId !== undefined && a.decisionId === b.decisionId && b.idempotentReplay === true,
    JSON.stringify(b),
  );
  const wallet = await get(`/v1/demo/players/${playerId}/wallet`, { headers });
  const balance = (await wallet.json()) as { available?: string };
  check(
    'stake held once (available 95.00)',
    balance.available === '95.00',
    JSON.stringify(balance),
  );
}

/**
 * A POST retried on another replica must carry its body (Caddy `request_buffers`, D119): with api-1 stopped, a burst of
 * reserves through the edge must all answer 200. Without buffering the retried request arrived with an empty body (400).
 */
async function checkRetryKeepsBody(): Promise<void> {
  const headers = { 'content-type': 'application/json', 'x-provider-key': providerKey };
  const suffix = randomBytes(4).toString('hex');
  const playerId = `SMOKE-RETRY-${suffix}`;
  await get('/v1/demo/players', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      players: [{ playerId, displayName: 'Retry', openingBalance: '1000.00', currency: 'USD' }],
    }),
  });
  const stopped = compose('stop', '--timeout', '1', 'api-1');
  check('api-1 stopped for the retry check', stopped.status === 0, stopped.stderr.trim());
  try {
    const statuses: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const response = await get('/v1/wallet/reserve', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          reserveId: `R-RETRY-${suffix}-${String(i)}`,
          playerId,
          currency: 'USD',
          stake: '1.00',
          potentialPayout: '2.30',
          selections: [{ eventId: 'E-1', market: 'Match winner', odds: '2.30', isLive: false }],
        }),
      });
      statuses.push(response.status);
    }
    check(
      '20 POSTs with a replica down all answer 200 (body kept on retry)',
      statuses.every((status) => status === 200),
      statuses.join(','),
    );
  } finally {
    compose('start', 'api-1');
  }
}

/** Simulator route: sticky by cookie to one web replica (D907). */
async function checkSticky(): Promise<void> {
  const first = await get('/api/simulation', { host: BACKOFFICE_HOST });
  const cookie = (first.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  check('simulation route sets the sticky cookie', cookie.startsWith('gannar_web='), cookie);
  const upstreams = new Set<string>();
  for (let i = 0; i < 12; i += 1) {
    const r = await get('/api/simulation', { host: BACKOFFICE_HOST, headers: { cookie } });
    upstreams.add(r.headers.get('x-gannar-upstream') ?? 'none');
  }
  check(
    '12 simulation requests with the cookie hit one replica',
    upstreams.size === 1 && !upstreams.has('none'),
    [...upstreams].join(','),
  );
}

function checkIsolation(): void {
  const ps = spawnSync(
    'docker',
    [
      'ps',
      '-a',
      '--filter',
      `label=com.docker.compose.project=${PROJECT}`,
      '--format',
      '{{.Names}}',
    ],
    { encoding: 'utf8' },
  );
  const count = ps.stdout.split('\n').filter(Boolean).length;
  check('containers exist under the compose project', count >= 8, ps.stdout);
}

try {
  if (checkModel() && bringUp()) {
    await checkEdge();
    await checkHosts();
    await checkPlayerRoutes();
    await checkReserve();
    await checkRetryKeepsBody();
    await checkSticky();
    checkIsolation();
  }
} catch (error) {
  failures += 1;
  console.error(error instanceof Error ? error.message : error);
} finally {
  if (!keep) compose('down', '--volumes', '--remove-orphans', '--timeout', '30');
  rmSync(workdir, { recursive: true, force: true });
}
console.log(failures === 0 ? 'SMOKE OK' : `SMOKE FAILED (${String(failures)})`);
process.exit(failures === 0 ? 0 : 1);
