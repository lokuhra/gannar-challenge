// Smoke test of the multi-replica stack (spec 005 CA-1). Host Node, no dependencies; Docker only.
// Usage: node scripts/smoke.ts [--compose infra/dev/docker-compose.stack.yml] [--no-up]
//          [--base-url http://127.0.0.1:8080] [--replica-urls http://127.0.0.1:3001,...]
// env:   PROVIDER_API_KEY (default: the local stack's), OPERATOR_USER / OPERATOR_PASSWORD
//        (default operator / operator-demo).
// Brings the stack up (`docker compose up -d --build --wait`) unless --no-up, then checks: every API
// replica healthy and answering /ready, the load balancer ready, /metrics reachable on a replica but
// not through the load balancer, a reserve -> debit -> settle round trip with exact balances and
// replays, and a clean reconciliation. Exit code 1 on the first failure.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const READY_TIMEOUT_MS = 120_000;

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}
const compose = option('compose') ?? 'infra/dev/docker-compose.stack.yml';
const baseUrl = option('base-url') ?? 'http://127.0.0.1:8080';
const replicaUrls = (
  option('replica-urls') ?? 'http://127.0.0.1:3001,http://127.0.0.1:3002,http://127.0.0.1:3003'
).split(',');
const providerKey = process.env['PROVIDER_API_KEY'] ?? 'gannar-stack-provider-key-dev-0001';
const operatorUser = process.env['OPERATOR_USER'] ?? 'operator';
const operatorPassword = process.env['OPERATOR_PASSWORD'] ?? 'operator-demo';

let checks = 0;
function check(condition: boolean, what: string, detail?: unknown): void {
  checks += 1;
  if (!condition) {
    throw new Error(`FAILED: ${what}${detail === undefined ? '' : ` (${JSON.stringify(detail)})`}`);
  }
  console.log(`ok   ${what}`);
}

function docker(args: string[]): string {
  const result = spawnSync('docker', ['compose', '-f', path.join(root, compose), ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`docker compose ${args.join(' ')}:\n${result.stderr}`);
  return result.stdout;
}

async function waitReady(url: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    const status = await fetch(`${url}/ready`).then(
      (response) => response.status,
      () => 0,
    );
    if (status === 200) return;
    if (Date.now() > deadline)
      throw new Error(`${url}/ready never answered 200 (last ${String(status)})`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

interface Reply {
  status: number;
  body: Record<string, unknown>;
}
async function call(
  method: string,
  url: string,
  body?: unknown,
  extra: Record<string, string> = {},
): Promise<Reply> {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-provider-key': providerKey, ...extra },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as Record<string, unknown> };
  } catch {
    return { status: response.status, body: { raw: text } };
  }
}

function balanceOf(reply: Reply): Record<string, unknown> {
  return reply.body['balance'] as Record<string, unknown>;
}

async function checkReplicas(): Promise<void> {
  const services = docker(['ps', '--format', 'json'])
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { Service: string; State: string; Health: string });
  const apis = services.filter((service) => /^api(-|$)/.test(service.Service));
  check(
    apis.length >= 3,
    'at least 3 API replicas are running',
    apis.map((a) => a.Service),
  );
  check(
    apis.every((api) => api.State === 'running' && api.Health === 'healthy'),
    'every API replica is healthy',
    apis,
  );
  for (const url of replicaUrls) {
    const ready = await call('GET', `${url}/ready`);
    check(ready.status === 200, `replica ${url} answers /ready`, ready);
    const metrics = await fetch(`${url}/metrics`);
    check(
      metrics.status === 200 && (await metrics.text()).includes('gannar_db_pool_max'),
      `replica ${url} exposes /metrics (loopback only)`,
    );
  }
  const publicMetrics = await fetch(`${baseUrl}/metrics`);
  check(
    publicMetrics.status === 404,
    '/metrics is not routed by the load balancer',
    publicMetrics.status,
  );
}

async function reserveStep(run: string, playerId: string, reserveId: string): Promise<void> {
  const created = await call('POST', `${baseUrl}/v1/demo/players`, {
    players: [{ playerId, displayName: 'Smoke', openingBalance: '100.00', currency: 'USD' }],
  });
  check(created.status === 201, 'demo player created through the load balancer', created);

  const reserveBody = {
    reserveId,
    playerId,
    currency: 'USD',
    stake: '10.00',
    potentialPayout: '25.00',
    selections: [{ eventId: `E-SM-${run}`, market: 'Match winner', odds: '2.50', isLive: false }],
  };
  const reserve = await call('POST', `${baseUrl}/v1/wallet/reserve`, reserveBody);
  check(
    reserve.status === 200 && reserve.body['decision'] === 'ACCEPTED',
    'reserve accepted',
    reserve,
  );
  check(
    balanceOf(reserve)['held'] === '10.00' && balanceOf(reserve)['available'] === '90.00',
    'stake held',
  );

  const replay = await call('POST', `${baseUrl}/v1/wallet/reserve`, reserveBody);
  check(
    replay.status === 200 && replay.body['idempotentReplay'] === true,
    'reserve replay is idempotent',
    replay,
  );
  check(
    replay.body['decisionId'] === reserve.body['decisionId'],
    'replay returns the stored decision',
  );
}

async function debitAndSettle(reserveId: string, playerId: string): Promise<void> {
  const debitBody = { reserveId, playerId, amount: '10.00' };
  const debit = await call('POST', `${baseUrl}/v1/wallet/debit`, debitBody);
  check(debit.status === 200 && debit.body['outcome'] === 'APPLIED', 'debit applied', debit);
  check(
    balanceOf(debit)['total'] === '90.00' && balanceOf(debit)['held'] === '0.00',
    'debit moved the hold to a charge',
  );
  const debitAgain = await call('POST', `${baseUrl}/v1/wallet/debit`, debitBody);
  check(
    debitAgain.status === 200 && balanceOf(debitAgain)['total'] === '90.00',
    'debit replay does not charge twice',
    debitAgain,
  );

  const settleBody = { reserveId, playerId, result: 'WON', payout: '25.00' };
  const settle = await call('POST', `${baseUrl}/v1/wallet/settle`, settleBody);
  check(settle.status === 200 && settle.body['outcome'] === 'APPLIED', 'settle applied', settle);
  check(balanceOf(settle)['total'] === '115.00', 'payout credited exactly once');
  const settleAgain = await call('POST', `${baseUrl}/v1/wallet/settle`, settleBody);
  check(
    settleAgain.status === 200 && balanceOf(settleAgain)['total'] === '115.00',
    'settle replay does not pay twice',
    settleAgain,
  );

  const wallet = await call('GET', `${baseUrl}/v1/demo/players/${playerId}/wallet`);
  check(
    wallet.status === 200 && wallet.body['total'] === '115.00',
    'wallet read through every path agrees',
    wallet,
  );
}

async function checkReconciliation(): Promise<void> {
  const login = await fetch(`${baseUrl}/v1/backoffice/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: operatorUser, password: operatorPassword }),
  });
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  check(
    login.ok && cookie !== undefined,
    'demo operator logs in through the load balancer',
    login.status,
  );
  const reconciliation = await call('GET', `${baseUrl}/v1/backoffice/reconciliation`, undefined, {
    cookie: cookie ?? '',
  });
  check(
    reconciliation.status === 200 &&
      reconciliation.body['status'] === 'OK' &&
      reconciliation.body['negativeBalances'] === 0,
    'reconciliation is clean',
    reconciliation,
  );
}

async function main(): Promise<void> {
  if (!process.argv.includes('--no-up')) {
    console.log(`bringing up ${compose}`);
    docker(['up', '-d', '--build', '--wait', '--wait-timeout', '300']);
  }
  await waitReady(baseUrl);
  check(true, `load balancer ${baseUrl} answers /ready`);
  await checkReplicas();
  const run = Date.now().toString(36);
  await reserveStep(run, `SM-${run}`, `R-SM-${run}`);
  await debitAndSettle(`R-SM-${run}`, `SM-${run}`);
  await checkReconciliation();
  console.log(`\nSMOKE PASSED (${String(checks)} checks)`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
