// T159: failover against the deployed server. Host Node 24, no dependencies.
//   PROVIDER_KEY=... node scripts/failover-deployed.ts --url https://play.host --server user@host [--rate 20] [--players 40]
// Steady traffic from its own players (reserve, debit, settle LOST) while containers of the compose
// project `gannar-challenge` (and only those) are killed over ssh. A request that fails is repeated with
// the same ids until it answers, as the provider does. At the end every wallet must equal the opening
// balance minus the stakes of the accepted bets, with nothing held. Exit 0 when everything holds.
import { HttpClient, type Answer } from './review-traffic/client.ts';
import { Provider, debitBody, money, reserveBody, settleBody } from './review-traffic/provider.ts';
import { execFileSync } from 'node:child_process';

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const url = (arg('url') ?? '').replace(/\/+$/, '');
const server = arg('server') ?? '';
const key = process.env['PROVIDER_KEY'] ?? '';
const rate = Number(arg('rate') ?? '20');
const playerCount = Number(arg('players') ?? '40');
if (!url || !server || !key) throw new Error('--url, --server and PROVIDER_KEY are required');
if (!/^[\w.-]+@[\w.-]+$/.test(server)) throw new Error('--server must look like user@host');

const PROJECT = 'gannar-challenge';
const OPENING = 100_000; // 1,000.00 in cents
const MAX_IN_FLIGHT = 300; // closed loop: a long outage must not pile up thousands of requests
const STAKE = 100; // 1.00
const run = `fo-${Date.now().toString(36)}`;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const provider = new Provider(new HttpClient(sleep), url, key);

/** Runs one command on the host. Only docker commands filtered to our project are ever built here. */
function remote(command: string): string {
  return execFileSync('ssh', [server, command], { encoding: 'utf8', timeout: 120_000 }).trim();
}
const ours = `docker ps -a --filter label=com.docker.compose.project=${PROJECT}`;
const containers = (name: string): string[] =>
  remote(`${ours} --filter name=${name} --format '{{.Names}}'`).split('\n').filter(Boolean);

const allOurs = (): string[] => remote(`${ours} --format '{{.Names}}'`).split('\n').filter(Boolean);

const runningApis = (): string[] =>
  remote(
    `docker ps --filter label=com.docker.compose.project=${PROJECT} --filter name=api- --format '{{.Names}}'`,
  )
    .split('\n')
    .filter(Boolean);

const players = Array.from({ length: playerCount }, (_, i) => `P-${run}-${String(i)}`);
const expectedLoss = new Map<string, number>(players.map((p) => [p, 0]));
const stats = {
  cycles: 0,
  accepted: 0,
  rejected: 0,
  retries: 0,
  slowest: 0,
  failedAttempts: 0,
  expired: 0,
};
const timeline: { at: number; ms: number }[] = [];
let stop = false;
const inFlight = new Set<Promise<void>>();
const inFlightCount = (): number => inFlight.size;
const started = Date.now();

/** Repeats a call with the very same body until it answers with something other than 5xx or a timeout. */
async function persist(
  operation: 'reserve' | 'debit' | 'settle',
  body: Record<string, unknown>,
): Promise<Answer> {
  const first = Date.now();
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const answer = await provider.operate(operation, body).catch(() => undefined);
    if (answer !== undefined && answer.status < 500) {
      const took = Date.now() - first;
      stats.slowest = Math.max(stats.slowest, took);
      if (took > 1_000) timeline.push({ at: Math.round((Date.now() - started) / 1_000), ms: took });
      return answer;
    }
    stats.retries += 1;
    await sleep(500);
  }
  throw new Error(`${operation} ${String(body['reserveId'])}: no answer in 200 s`);
}

async function cycle(playerId: string, n: number): Promise<void> {
  const id = `R-${run}-${playerId.split('-').pop() ?? ''}-${String(n)}`;
  const reserve = await persist('reserve', reserveBody(id, playerId, STAKE));
  stats.cycles += 1;
  if (reserve.body['decision'] !== 'ACCEPTED') {
    stats.rejected += 1;
    return;
  }
  stats.accepted += 1;
  const debit = await persist('debit', debitBody(id, playerId, STAKE));
  if (debit.status !== 200) {
    // The hold expired before the debit could arrive (outage longer than the hold TTL): released, never charged.
    stats.expired += 1;
    return;
  }
  await persist('settle', settleBody(id, playerId, 0));
  expectedLoss.set(playerId, (expectedLoss.get(playerId) ?? 0) + STAKE);
}

async function traffic(): Promise<void> {
  let n = 0;
  while (!stop) {
    if (inFlight.size >= MAX_IN_FLIGHT) {
      await sleep(50);
      continue;
    }
    const playerId = players[n % players.length] as string;
    const task = cycle(playerId, n).catch((error: unknown) => {
      console.log(`FAIL  cycle ${String(error)}`);
      failed += 1;
    });
    inFlight.add(task);
    void task.finally(() => inFlight.delete(task));
    n += 1;
    await sleep(1_000 / rate);
  }
  await Promise.all(inFlight);
}

let failed = 0;
const check = (name: string, ok: boolean, detail: string): void => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
};
const seconds = (): string => `${String(Math.round((Date.now() - started) / 1_000))}s`;

async function healthy(ms: number): Promise<number> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(3_000) });
      if (r.status === 200) return Date.now() - t0;
    } catch {
      // not back yet
    }
    await sleep(500);
  }
  return -1;
}

async function phase(title: string, fault: () => void, settleMs = 25_000): Promise<void> {
  console.log(`\n## ${title} (t=${seconds()})`);
  const before = { ...stats };
  const t0 = Date.now();
  fault();
  const back = await healthy(60_000);
  console.log(
    `INFO  /health answers again after ${back < 0 ? 'more than 60 s' : `${String(back)} ms`}`,
  );
  await sleep(settleMs);
  const listing = (): string[] =>
    remote(`${ours} --format '{{.Names}}|{{.Status}}'`).split('\n').filter(Boolean);
  const stopped = listing()
    .filter((l) => /Exited \((?!0\))/.test(l))
    .map((l) => l.split('|')[0] ?? '');
  // docker kill counts as a manual stop for the restart policy: bring them back the way an operator would.
  if (stopped.length > 0) {
    console.log(
      `INFO  stayed down after the kill (manual stop, no automatic restart): ${stopped.join(' ')}`,
    );
    remote(`docker start ${stopped.join(' ')}`);
    await sleep(settleMs / 2);
  }
  const notUp = listing().filter(
    (l) => (!/\|Up /.test(l) && !/migrate/.test(l)) || /unhealthy|Restarting|starting/.test(l),
  );
  check(
    `${title}: every container of the project is up again`,
    notUp.length === 0,
    notUp.join(' ; ') || 'all up',
  );
  console.log(
    `INFO  in the phase: ${String(stats.cycles - before.cycles)} cycles, ${String(stats.retries - before.retries)} repeated requests, ${String(Math.round((Date.now() - t0) / 1_000))}s`,
  );
}

async function main(): Promise<void> {
  console.log(
    `failover-deployed ${run}: ${url}, ${String(rate)} cycles/s, ${String(playerCount)} players`,
  );
  const created = await provider.createPlayers(players, OPENING);
  check('create the probe players', created.status === 201, `HTTP ${String(created.status)}`);
  const load = traffic();
  const ticker = setInterval(() => {
    console.log(
      `TICK  t=${seconds()} cycles=${String(stats.cycles)} accepted=${String(stats.accepted)} retries=${String(stats.retries)} inflight=${String(inFlightCount())}`,
    );
  }, 10_000);
  await sleep(15_000);
  const one = (name: string): string => containers(name)[0] ?? '';

  await phase('kill one API replica', () => remote(`docker kill ${one('api-2-1')}`));
  await phase('kill one web replica', () => remote(`docker kill ${one('web-1-1')}`));
  await phase('kill one cloudflared connector', () =>
    remote(`docker kill ${one('cloudflared-1-1')}`),
  );
  await phase('kill every API replica at once', () =>
    remote(`docker kill ${runningApis().join(' ')}`),
  );
  await phase('SIGKILL PostgreSQL', () => remote(`docker kill ${one('postgres-1')}`), 40_000);
  await phase(
    'restart every container of the project',
    () => remote(`docker restart ${allOurs().join(' ')}`),
    40_000,
  );

  stop = true;
  await load;
  clearInterval(ticker);
  console.log(`\n## Result (t=${seconds()})`);
  console.log(
    `INFO  ${String(stats.cycles)} cycles, ${String(stats.accepted)} accepted, ${String(stats.rejected)} rejected, ${String(stats.expired)} expired before the debit, ${String(stats.retries)} repeated requests, slowest ${String(stats.slowest)} ms`,
  );
  console.log(`INFO  requests over 1 s (second, ms): ${JSON.stringify(timeline.slice(0, 40))}`);
  let exact = 0;
  for (const playerId of players) {
    const wallet = await provider.wallet(playerId);
    const want = OPENING - (expectedLoss.get(playerId) ?? 0);
    if (wallet && wallet.total === want && wallet.held === 0) exact += 1;
    else
      console.log(
        `FAIL  ${playerId}: wallet ${JSON.stringify(wallet)} expected total ${money(want)} held 0.00`,
      );
  }
  check(
    'every wallet equals opening minus the accepted stakes, nothing held',
    exact === players.length,
    `${String(exact)} of ${String(players.length)}`,
  );
  check('no cycle was lost', failed === 0, `${String(failed)} failed cycles`);
  console.log(`\n${failed === 0 ? 'ALL HOLD' : String(failed) + ' FAILED'}`);
  process.exitCode = failed === 0 ? 0 : 1;
}

await main().catch((error: unknown) => {
  // Never leave the host with containers that this script stopped.
  const down = remote(`${ours} --filter status=exited --format '{{.Names}}'`)
    .split('\n')
    .filter((n) => n && !/migrate/.test(n));
  if (down.length > 0) remote(`docker start ${down.join(' ')}`);
  console.log(`FAIL  script error: ${String(error)}`);
  process.exitCode = 1;
});
