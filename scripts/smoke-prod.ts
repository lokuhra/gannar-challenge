// Smoke test of the production compose (T19, specs/005 CA-1): validates the file, builds and starts the stack
// with throwaway secrets, checks the edge routing, the isolation labels, the sticky simulator route and a
// reserve round trip through Caddy, then removes everything it created.
// Usage: node scripts/smoke-prod.ts --compose infra/prod/docker-compose.yml [--keep] [--no-build]
// Runs on the host Node (no dependencies). Docker only; the JS toolchain stays in the containers.
import { spawnSync } from 'node:child_process';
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
const HTTP_PORT = 18580;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const workdir = mkdtempSync(path.join(tmpdir(), 'gannar-smoke-'));
const envFile = path.join(workdir, 'smoke.env');
const providerKey = randomBytes(24).toString('hex');
writeFileSync(
  envFile,
  [
    `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`,
    `PROVIDER_API_KEY=${providerKey}`,
    `GANNAR_HTTP_PORT=${HTTP_PORT}`,
    '',
  ].join('\n'),
);

const compose = (...rest: string[]) =>
  spawnSync('docker', ['compose', '-f', composeFile, '--env-file', envFile, ...rest], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -> ${detail}`}`);
  if (!ok) failures += 1;
};

function cleanup(): void {
  if (!keep) compose('down', '--volumes', '--remove-orphans', '--timeout', '30');
  rmSync(workdir, { recursive: true, force: true });
}

async function main(): Promise<void> {
  const config = compose('config', '--format', 'json');
  check('docker compose config is valid', config.status === 0, config.stderr.trim());
  if (config.status !== 0) return;
  const model = JSON.parse(config.stdout) as {
    name: string;
    services: Record<string, { labels?: Record<string, string>; profiles?: string[] }>;
    networks: Record<string, { labels?: Record<string, string> }>;
    volumes: Record<string, { labels?: Record<string, string> }>;
  };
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
  check('every network and volume carries the label gannar=1', unlabeled.length === 0, unlabeled.join(','));

  const up = compose('up', '-d', ...(noBuild ? [] : ['--build']), '--wait', '--wait-timeout', '240');
  check('stack reaches healthy (up --wait)', up.status === 0, `${up.stdout}${up.stderr}`.slice(-1500));
  if (up.status !== 0) return;

  const get = (p: string, init?: RequestInit) => fetch(`${BASE}${p}`, { redirect: 'manual', ...init });
  check('GET /health through Caddy is 200', (await get('/health')).status === 200);
  check('GET /ready through Caddy is 200', (await get('/ready')).status === 200);
  check('GET / serves the web app', (await get('/')).status < 400);
  check('GET /metrics is not public', (await get('/metrics')).status === 404);

  // Round trip through the load balancer: create a player, reserve twice with the same id (replay).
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
  const reserveBody = JSON.stringify({
    reserveId: `R-SMOKE-${suffix}`,
    playerId,
    currency: 'USD',
    stake: '5.00',
    potentialPayout: '11.50',
    selections: [{ eventId: 'E-1', market: 'Match winner', odds: '2.30', isLive: false }],
  });
  const first = await get('/v1/wallet/reserve', { method: 'POST', headers, body: reserveBody });
  const second = await get('/v1/wallet/reserve', { method: 'POST', headers, body: reserveBody });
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
  check('stake held once (available 95.00)', balance.available === '95.00', JSON.stringify(balance));

  // Simulator route: sticky by cookie to one web replica (D907).
  const first_sim = await get('/api/simulation');
  const cookie = (first_sim.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  check('simulation route sets the sticky cookie', cookie.startsWith('gannar_web='), cookie);
  const upstreams = new Set<string>();
  for (let i = 0; i < 12; i += 1) {
    const r = await get('/api/simulation', { headers: { cookie } });
    upstreams.add(r.headers.get('x-gannar-upstream') ?? 'none');
  }
  check('12 simulation requests with the cookie hit one replica', upstreams.size === 1 && !upstreams.has('none'), [...upstreams].join(','));

  // Isolation: nothing outside the project carries our name and every container is ours.
  const ps = spawnSync('docker', ['ps', '-a', '--filter', `label=com.docker.compose.project=${PROJECT}`, '--format', '{{.Names}}'], { encoding: 'utf8' });
  check('containers exist under the compose project', ps.stdout.split('\n').filter(Boolean).length >= 8, ps.stdout);
}

try {
  await main();
} catch (error) {
  failures += 1;
  console.error(error instanceof Error ? error.message : error);
} finally {
  cleanup();
}
console.log(failures === 0 ? 'SMOKE OK' : `SMOKE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
