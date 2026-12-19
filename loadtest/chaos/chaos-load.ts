// Chaos under load (T17, spec 005 CA-2 and CA-3) on the T14 stack: Postgres + 3 API replicas + Caddy.
//
//   node loadtest/run.ts chaos [kill-replica|replica-down|restart-stack|all] [--naive] [--keep] [--no-up]
//        [--rate N (default 1000)] [--witness-rate 40]        (same program: node loadtest/chaos/chaos-load.ts)
//
// Every scenario runs two providers at once against the load balancer (:8080):
//   * k6 `reserve-1000rps` (the T16 script, unchanged) offers the rest of the 1,000 req/s (the total
//     with the witness is `--rate`) of reserve and debit. It
//     does not retry and does not remember anything: it is the load, and its failure rate is the
//     success rate clients see (CA-2).
//   * a witness provider (a few dozen bets per second, each one reserve -> debit -> settle, or
//     reserve -> settle -> late debit) that behaves like a real provider: a call that gets no final
//     answer (5xx, 408/429, timeout, connection error) is re-sent with the SAME key and payload until
//     it is answered, and after the run it re-sends every call answered in the 2 s before each
//     event (it cannot tell those from lost ones). It knows exactly what each wallet must hold, so
//     the two-sided reconciliation is exact for its players, and its per-request timeline gives the
//     error window and the recovery time of each event.
//
// Scenarios (SIGKILL, no graceful shutdown; times are seconds after the load starts):
//   kill-replica   api-1 at 15 s, api-2 at 40 s, api-3 at 65 s; each down 10 s, then started. 100 s.
//   replica-down   api-1 at 20 s and it stays down: two replicas carry the whole load for 75 s (T58).
//   restart-stack  Postgres at 20 s (down 6 s), then the WHOLE stack (3 replicas, Caddy, Postgres)
//                  at 55 s (down 6 s). 100 s.
//
// Verdict: the T15 checks on the witness (nothing lost, nothing duplicated, idempotent replays,
// two-sided reconciliation), the API's own reconciliation over every wallet (k6 players included),
// global SQL checks (no negative balance, no money movement applied twice, wallets equal their
// ledger), and the CA-2 / CA-3 thresholds. --naive swaps wallet_settle for the T15 variant without
// the idempotency claim: the verdict must FAIL (red run). Exit code 0 only when everything passes.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { K6_IMAGE, containerUrl, type Summary } from '../k6/src/report.ts';
import {
  BASE_URL,
  PROVIDER_KEY,
  createPlayers,
  failureReasons,
  httpTransport,
  operatorCookie,
  publishChaosRules,
} from './harness.ts';
import {
  buildPlan,
  debitCall,
  reserveCall,
  settleCall,
  type BetPlan,
  type Call,
  type Plan,
} from './plan.ts';
import { DeliveryLog, type Delivery } from './provider.ts';
import {
  API_SERVICES,
  REPLICA_URLS,
  compose,
  killServices,
  sleep,
  sqlFile,
  sqlJson,
  startServices,
  waitReady,
} from './stack.ts';
import {
  sampleReplicas,
  samplePostgres,
  shedPerSecond,
  type PostgresSample,
  type ReplicaSample,
} from './replica-sampler.ts';
import {
  measureEvent,
  perSecond,
  successRate,
  type EventMeasure,
  type Sample,
} from './timeline.ts';
import { allChecks, renderChecks, type Check } from './verdict.ts';
import { readWalletSide } from './wallet-side.ts';

const root = path.resolve(import.meta.dirname, '..', '..');
const evidenceDir = path.join(root, 'docs', 'test-evidence');
const CHECKPOINT_WINDOW_MS = 2_000;
const ATTEMPT_TIMEOUT_MS = 5_000;
/** A provider gives up on a call only after this long; every call must be answered before. */
const CALL_DEADLINE_MS = 180_000;
const K6_PLAYERS = 2_000;

type ScenarioName = 'kill-replica' | 'replica-down' | 'restart-stack' | 'steady';

interface ChaosEvent {
  readonly name: string;
  readonly atSeconds: number;
  /** Kills, waits, starts and returns once the stack answers again. */
  readonly perform: () => Promise<void>;
}

interface ScenarioSpec {
  readonly durationSeconds: number;
  readonly events: readonly ChaosEvent[];
  /** CA-2: k6 failure rate must stay under this (undefined: measured, not gated). */
  readonly maxK6FailureRate?: number;
  /** T58: k6 p99 of the reserve over the whole run, kill windows included, stays under this. */
  readonly maxReserveP99Ms?: number;
  /** Witness success rate over the whole run must stay above this (undefined: not gated). */
  readonly minWitnessSuccessRate?: number;
  /** Recovery (last failed request minus event start) must stay under this, per event. */
  readonly maxRecoverySeconds: number;
}

const stampNow = (): string => new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
const flag = (name: string): boolean => process.argv.includes(`--${name}`);
function option(name: string, fallback: number): number {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(process.argv[at + 1]);
}

const args = {
  isNaive: flag('naive'),
  keep: flag('keep'),
  up: !flag('no-up'),
  /** 0: each scenario uses its own default (`defaultRate`). */
  rate: option('rate', 0),
  witnessRate: option('witness-rate', 40),
  durationOverride: option('duration', 0),
};

function killReplica(
  service: (typeof API_SERVICES)[number],
  index: number,
  down: number,
  atSeconds = 15 + 25 * index,
): ChaosEvent {
  return {
    name: `kill ${service}`,
    atSeconds,
    perform: async (): Promise<void> => {
      await killServices([service]);
      await sleep(down * 1_000);
      await startServices([service]);
      await waitReady([REPLICA_URLS[index] ?? '']);
    },
  };
}

function scenarioSpec(name: ScenarioName): ScenarioSpec {
  // Control: the same two providers and no event, to read the noise floor of this machine.
  if (name === 'steady') return { durationSeconds: 100, events: [], maxRecoverySeconds: 0 };
  if (name === 'kill-replica') {
    return {
      durationSeconds: 100,
      events: API_SERVICES.map((service, index) => killReplica(service, index, 10)),
      // T58: the balancer hides the kill, so no client sees a 5xx at all.
      maxK6FailureRate: 0,
      minWitnessSuccessRate: 0.995,
      maxReserveP99Ms: 300,
      maxRecoverySeconds: 10,
    };
  }
  if (name === 'replica-down') {
    return {
      durationSeconds: 100,
      events: [killReplica('api-1', 0, 75, 20)],
      maxK6FailureRate: 0,
      minWitnessSuccessRate: 0.995,
      maxReserveP99Ms: 300,
      maxRecoverySeconds: 10,
    };
  }
  return {
    durationSeconds: 100,
    events: [
      {
        name: 'restart postgres',
        atSeconds: 20,
        perform: async () => {
          await killServices(['postgres']);
          await sleep(6_000);
          await startServices(['postgres']);
          await waitReady([BASE_URL, ...REPLICA_URLS]);
        },
      },
      {
        name: 'restart whole stack',
        atSeconds: 55,
        perform: async () => {
          await killServices([...API_SERVICES, 'caddy', 'postgres']);
          await sleep(6_000);
          await startServices(['postgres', ...API_SERVICES, 'caddy']);
          await waitReady([BASE_URL, ...REPLICA_URLS]);
        },
      },
    ],
    maxRecoverySeconds: 60,
  };
}

// ---------------------------------------------------------------------------------- witness provider

class Witness {
  readonly log = new DeliveryLog();
  readonly samples: Sample[] = [];
  private readonly transport = httpTransport(ATTEMPT_TIMEOUT_MS);

  /** Sends until a final answer (any status below 500, not 408/429) or the deadline. */
  async send(call: Call): Promise<Delivery> {
    const delivery = this.log.record(call);
    const give = Date.now() + CALL_DEADLINE_MS;
    for (let attempt = 0; Date.now() < give; attempt += 1) {
      delivery.attempts += 1;
      const sentAt = this.log.elapsed();
      const answer = await this.transport(call);
      this.samples.push({
        atMs: sentAt,
        ok: answer.kind === 'answered',
        latencyMs: this.log.elapsed() - sentAt,
      });
      if (answer.kind === 'answered') {
        delivery.answer = answer;
        delivery.answeredAt = this.log.elapsed();
        return delivery;
      }
      delivery.answer = answer;
      await sleep(Math.min(1_000, 100 * 2 ** Math.min(attempt, 4)) * (0.5 + Math.random()));
    }
    return delivery;
  }

  private isApplied(delivery: Delivery): boolean {
    return (
      delivery.answer?.kind === 'answered' &&
      delivery.answer.status >= 200 &&
      delivery.answer.status < 300
    );
  }

  /** One bet as the provider lives it; stops at the first refusal (the verdict reports it). */
  async flow(bet: BetPlan): Promise<void> {
    const steps = bet.isEarlySettle
      ? [reserveCall(bet), settleCall(bet), debitCall(bet)]
      : [reserveCall(bet), debitCall(bet), settleCall(bet)];
    for (const call of steps) {
      if (!this.isApplied(await this.send(call))) return;
    }
  }

  /** The provider cannot tell answered calls around an outage from lost ones: it re-sends them. */
  async resendAround(atMs: number): Promise<number> {
    const window = this.log.answeredBetween(atMs - CHECKPOINT_WINDOW_MS, atMs);
    const replayer = httpTransport(15_000);
    await Promise.all(
      window.map(async (delivery) => {
        for (let round = 0; round < 20; round += 1) {
          const answer = await replayer(delivery.call);
          if (answer.kind === 'answered') {
            delivery.replayAnswers.push(answer);
            return;
          }
          await sleep(1_000);
        }
      }),
    );
    return window.length;
  }
}

// -------------------------------------------------------------------------------------------- k6 side

interface K6Result {
  readonly exitCode: number;
  readonly requests: number;
  readonly failedRate: number;
  readonly reserveP99: number;
  readonly dropped: number;
  readonly summaryFile: string;
}

/** The witness sends about 3 requests per bet: k6 gets the rest, so the total offered stays `--rate`. */
let currentRate = 1_000;
/** Offered load: the CA-13 rate, also with a replica down (T58; the D119 exception is reverted). */
const DEFAULT_RATE = 1_000;
const k6Rate = (): number => currentRate - Math.round(args.witnessRate * 3);

function startK6(runId: string, durationSeconds: number, prefix: string): Promise<K6Result> {
  const settings: Record<string, string> = {
    API_URL: containerUrl(BASE_URL),
    PROVIDER_KEY,
    RUN_ID: runId,
    LOAD_RATE: String(k6Rate()),
    LOAD_DURATION: `${String(durationSeconds)}s`,
    LOAD_PLAYERS: String(K6_PLAYERS),
    EVIDENCE_PREFIX: prefix,
  };
  const child = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--add-host',
      'host.docker.internal:host-gateway',
      '-v',
      `${path.join(root, 'loadtest', 'k6', 'src')}:/scripts:ro`,
      '-v',
      `${evidenceDir}:/out`,
      ...Object.entries(settings).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      K6_IMAGE,
      'run',
      '--quiet',
      '/scripts/reserve-1000rps.ts',
    ],
    { stdio: 'inherit', windowsHide: true },
  );
  const summaryFile = path.join(evidenceDir, `${prefix}-summary.json`);
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => {
      // 99: thresholds crossed. Expected here: the T16 thresholds assume no chaos (zero errors).
      if (code !== 0 && code !== 99) {
        reject(new Error(`k6 failed to run (exit ${String(code)})`));
        return;
      }
      const summary = JSON.parse(readFileSync(summaryFile, 'utf8')) as Summary;
      const value = (metric: string, field: string): number =>
        summary.metrics[metric]?.values[field] ?? 0;
      resolve({
        exitCode: code,
        requests: value('http_reqs', 'count'),
        failedRate: value('http_req_failed', 'rate'),
        reserveP99: value('http_req_duration{endpoint:reserve}', 'p(99)'),
        dropped: value('dropped_iterations', 'count'),
        summaryFile,
      });
    });
  });
}

/** k6 creates its players in setup(); the load (and the clock of the events) starts right after. */
async function waitK6Load(runId: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const created = await sqlJson<number>(
      `SELECT count(*) FROM wallets WHERE player_id LIKE 'LT-${runId}-%'`,
    ).catch(() => 0);
    if (created >= K6_PLAYERS) return;
    await sleep(300);
  }
  throw new Error('k6 never created its players');
}

// --------------------------------------------------------------------------------- global SQL checks

async function globalChecks(): Promise<Check[]> {
  const facts = await sqlJson<{
    wallets: number;
    negative: number;
    offLedger: number;
    duplicated: number;
  }>(`SELECT json_build_object(
    'wallets', (SELECT count(*) FROM wallets),
    'negative', (SELECT count(*) FROM wallets WHERE balance < 0 OR held < 0 OR balance < held OR exposure < 0),
    'offLedger', (SELECT count(*) FROM wallets w LEFT JOIN (SELECT player_id, sum(balance_delta) AS b,
        sum(held_delta) AS h FROM ledger GROUP BY player_id) l USING (player_id)
        WHERE w.balance <> w.opening_balance + coalesce(l.b, 0) OR w.held <> coalesce(l.h, 0)),
    'duplicated', (SELECT count(*) FROM (SELECT 1 FROM ledger WHERE reserve_id IS NOT NULL
        GROUP BY reserve_id, kind HAVING count(*) > 1) d))`);
  const check = (name: string, ok: boolean, detail: string): Check => ({ name, ok, detail });
  return [
    check(
      'global: no wallet negative (balance, held, available, exposure), k6 players included',
      facts.negative === 0,
      `${String(facts.negative)} of ${String(facts.wallets)} wallets`,
    ),
    check(
      'global: every wallet equals opening + its ledger, k6 players included',
      facts.offLedger === 0,
      `${String(facts.offLedger)} of ${String(facts.wallets)} wallets off the ledger`,
    ),
    check(
      'global: no money movement applied twice (one ledger row per bet and kind, all bets)',
      facts.duplicated === 0,
      `${String(facts.duplicated)} duplicated (bet, kind) pairs`,
    ),
  ];
}

// ------------------------------------------------------------------------------------------ scenario

interface Fired {
  readonly name: string;
  readonly atMs: number;
  readonly backAtMs: number;
}

async function runEvents(spec: ScenarioSpec, witness: Witness): Promise<Fired[]> {
  const fired: Fired[] = [];
  for (const event of spec.events) {
    const wait = event.atSeconds * 1_000 - witness.log.elapsed();
    if (wait > 0) await sleep(wait);
    const atMs = witness.log.elapsed();
    console.log(`  t=${(atMs / 1000).toFixed(1)} s: ${event.name}`);
    await event.perform();
    const backAtMs = witness.log.elapsed();
    console.log(`  t=${(backAtMs / 1000).toFixed(1)} s: back (${event.name}), ready`);
    fired.push({ name: event.name, atMs, backAtMs });
  }
  return fired;
}

interface Outcome {
  readonly passed: boolean;
  readonly report: string;
}

function thresholdChecks(
  spec: ScenarioSpec,
  k6Result: K6Result,
  witness: Witness,
  measures: readonly [Fired, EventMeasure][],
): Check[] {
  const witnessRate = successRate(witness.samples);
  const gates: Check[] = [];
  if (spec.maxK6FailureRate !== undefined) {
    gates.push({
      name: `CA-2: k6 success rate at least ${((1 - spec.maxK6FailureRate) * 100).toFixed(1)}% through every replica kill`,
      ok: k6Result.failedRate <= spec.maxK6FailureRate,
      detail: `${((1 - k6Result.failedRate) * 100).toFixed(3)}% of ${String(k6Result.requests)} requests`,
    });
  }
  if (spec.maxReserveP99Ms !== undefined) {
    gates.push({
      name: `CA-6: reserve p99 under ${String(spec.maxReserveP99Ms)} ms over the whole run`,
      ok: k6Result.reserveP99 < spec.maxReserveP99Ms,
      detail: `${k6Result.reserveP99.toFixed(0)} ms`,
    });
  }
  if (spec.minWitnessSuccessRate !== undefined) {
    gates.push({
      name: `CA-2: witness success rate above ${(spec.minWitnessSuccessRate * 100).toFixed(1)}%`,
      ok: witnessRate > spec.minWitnessSuccessRate,
      detail: `${(witnessRate * 100).toFixed(3)}% of ${String(witness.samples.length)} sends`,
    });
  }
  gates.push({
    name: `recovery: every event ends with all requests succeeding within ${String(spec.maxRecoverySeconds)} s`,
    ok: measures.every(([, m]) => m.recoveryMs <= spec.maxRecoverySeconds * 1_000),
    detail: measures.map(([e, m]) => `${e.name} ${(m.recoveryMs / 1000).toFixed(1)} s`).join(', '),
  });
  return gates;
}

interface Driven {
  readonly witness: Witness;
  readonly k6Result: K6Result;
  readonly fired: readonly Fired[];
  readonly loadEndsAt: number;
  readonly replicaSamples: readonly ReplicaSample[];
  readonly postgresSamples: readonly PostgresSample[];
}

/** Starts k6, waits for its load, then runs the witness flows and the chaos events side by side. */
async function driveLoad(
  spec: ScenarioSpec,
  plan: Plan,
  run: { runId: string; durationSeconds: number; prefix: string },
): Promise<Driven> {
  const k6 = startK6(run.runId, run.durationSeconds, run.prefix);
  k6.catch(() => undefined);
  await waitK6Load(run.runId);
  const witness = new Witness();
  const replicaSamples: ReplicaSample[] = [];
  const postgresSamples: PostgresSample[] = [];
  const stopSampling = new AbortController();
  const sampling = Promise.all([
    sampleReplicas(replicaSamples, () => witness.log.elapsed(), stopSampling.signal),
    samplePostgres(postgresSamples, () => witness.log.elapsed(), stopSampling.signal),
  ]);
  console.log('load running: events start now');
  const events = runEvents(spec, witness);
  const flows: Promise<void>[] = [];
  const interval = 1_000 / args.witnessRate;
  const started = Date.now();
  for (const [index, bet] of plan.bets.entries()) {
    const due = started + index * interval - Date.now();
    if (due > 0) await sleep(due);
    flows.push(witness.flow(bet));
  }
  const loadEndsAt = witness.log.elapsed();
  const [k6Result, fired] = await Promise.all([k6, events, Promise.all(flows)] as const).then(
    ([a, b]) => [a, b] as const,
  );
  stopSampling.abort();
  await sampling;
  return { witness, k6Result, fired, loadEndsAt, replicaSamples, postgresSamples };
}

/** The witness plan, the chaos rule set on every replica and the players of the run. */
async function prepare(name: ScenarioName, runId: string, durationSeconds: number): Promise<Plan> {
  const betCount = args.witnessRate * (durationSeconds - 5);
  const plan = buildPlan({
    runId,
    playerCount: Math.max(50, Math.floor(betCount / 4)),
    betCount,
    earlyShare: 0.3,
    eventCount: 200,
    seed: 17,
  });
  currentRate = args.rate > 0 ? args.rate : DEFAULT_RATE;
  console.log(
    `\n== ${name}${args.isNaive ? ' (NAIVE variant, must fail)' : ''}: ${String(k6Rate())} req/s k6 + ` +
      `${String(args.witnessRate)} bets/s witness for ${String(durationSeconds)} s, run ${runId}`,
  );
  await waitReady([BASE_URL, ...REPLICA_URLS]);
  const cookie = await operatorCookie();
  const version = await publishChaosRules(
    cookie,
    `T17 chaos ${name}: holds outlive the run (D116)`,
  );
  console.log(`rule set v${String(version)} active on every replica`);
  await createPlayers(plan);
  return plan;
}

async function runScenario(name: ScenarioName): Promise<Outcome> {
  const spec = scenarioSpec(name);
  const durationSeconds = args.durationOverride > 0 ? args.durationOverride : spec.durationSeconds;
  const runId = Date.now().toString(36);
  const prefix = `${stampNow()}-T17-${name}-k6${args.isNaive ? '-naive' : ''}`;
  const plan = await prepare(name, runId, durationSeconds);

  const { witness, k6Result, fired, loadEndsAt, replicaSamples, postgresSamples } = await driveLoad(
    spec,
    plan,
    {
      runId,
      durationSeconds,
      prefix,
    },
  );
  await waitReady([BASE_URL, ...REPLICA_URLS]);
  let resent = 0;
  for (const event of fired) resent += await witness.resendAround(event.atMs);

  const side = await readWalletSide(plan, BASE_URL, await operatorCookie());
  const checks: Check[] = [...allChecks(plan, witness.log, side), ...(await globalChecks())];

  // Thresholds: CA-2 (success rate), the recovery bound, and the guarantees above.
  const measures = fired.map((event, index): [Fired, EventMeasure] => [
    event,
    measureEvent(witness.samples, {
      atMs: event.atMs,
      until: fired[index + 1]?.atMs ?? witness.log.elapsed(),
    }),
  ]);
  const all = [...checks, ...thresholdChecks(spec, k6Result, witness, measures)];
  console.log(`\n${renderChecks(all)}`);

  const report = renderReport({
    name,
    runId,
    durationSeconds,
    loadEndsAt,
    resent,
    k6Result,
    measures,
    witness,
    replicaSamples,
    postgresSamples,
    all,
    plan: { bets: plan.bets.length, players: plan.players.length },
    server: side.server,
  });
  return { passed: all.every((c) => c.ok), report };
}

// -------------------------------------------------------------------------------------------- report

interface ReportInput {
  readonly name: string;
  readonly runId: string;
  readonly durationSeconds: number;
  readonly loadEndsAt: number;
  readonly resent: number;
  readonly k6Result: K6Result;
  readonly measures: readonly [Fired, EventMeasure][];
  readonly witness: Witness;
  readonly replicaSamples: readonly ReplicaSample[];
  readonly postgresSamples: readonly PostgresSample[];
  readonly all: readonly Check[];
  readonly plan: { bets: number; players: number };
  readonly server: unknown;
}

function shedTable(samples: readonly ReplicaSample[], pg: readonly PostgresSample[]): string {
  const rows = shedPerSecond(samples);
  const waits = (second: number): string =>
    Object.entries(pg.find((p) => Math.floor(p.atMs / 1000) === second)?.waits ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, n]) => `${name || 'cpu'} ${String(n)}`)
      .join(', ');
  if (rows.length === 0) return 'none';
  return [
    '| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |',
    '|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${String(r.second)} | ${r.shed.join(' / ')} | ${String(r.maxWaiting)} | ${waits(r.second)} |`,
    ),
  ].join('\n');
}

function renderReport(input: ReportInput): string {
  const s = (ms: number): string => (ms / 1000).toFixed(1);
  const rows = input.measures.map(
    ([event, m]) =>
      `| ${event.name} | ${s(event.atMs)} | ${s(event.backAtMs - event.atMs)} | ${String(m.failures)} / ${String(m.requests)} | ` +
      `${m.firstFailureAt === null ? '-' : s(m.firstFailureAt - event.atMs)} | ${s(m.errorWindowMs)} | ${s(m.recoveryMs)} | ${m.p99LatencyMs.toFixed(0)} |`,
  );
  const failing = perSecond(input.witness.samples).filter(([, , failures]) => failures > 0);
  const reasons = [...failureReasons].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const delivered = [...input.witness.log.deliveries.values()];
  const retried = delivered.filter((d) => d.attempts > 1).length;
  const lostAnswer = delivered.filter(
    (d) =>
      d.attempts > 1 && d.answer?.kind === 'answered' && d.answer.body['idempotentReplay'] === true,
  ).length;
  return [
    `# T17 chaos ${input.name}${args.isNaive ? ' (NAIVE variant)' : ''}: ${input.all.every((c) => c.ok) ? 'PASS' : 'FAIL'}`,
    '',
    `Run ${input.runId}. k6 \`reserve-1000rps\` at ${String(k6Rate())} req/s for ${String(input.durationSeconds)} s (summary: \`${path.basename(input.k6Result.summaryFile)}\`) ` +
      `plus a witness provider of ${String(args.witnessRate)} bets/s (${String(input.plan.bets)} bets, ${String(input.plan.players)} players, 3 calls each, retrying with the same keys).`,
    '',
    `k6: ${String(input.k6Result.requests)} requests, failed ${(input.k6Result.failedRate * 100).toFixed(3)}%, reserve p99 ${input.k6Result.reserveP99.toFixed(0)} ms (whole run, outages included), dropped iterations ${String(input.k6Result.dropped)}.`,
    `Witness: ${String(input.witness.samples.length)} sends, ${String(retried)} calls needed a retry, ${String(lostAnswer)} of them had been applied before their answer was lost (the retry returned the stored response); ${String(input.resent)} answered calls around the events re-sent at the end (checkpoint window).`,
    `Unanswered sends by reason: ${JSON.stringify(Object.fromEntries(reasons))}`,
    '',
    '## Events (witness timeline; times in seconds after the load started)',
    '',
    '| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |',
    '|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
    "Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.",
    '',
    '## Seconds with failed requests (witness)',
    '',
    failing.length === 0
      ? 'none'
      : '| Second | Sent | Failed |\n|---|---|---|\n' +
        failing.map(([a, b, c]) => `| ${String(a)} | ${String(b)} | ${String(c)} |`).join('\n'),
    '',
    '## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)',
    '',
    shedTable(input.replicaSamples, input.postgresSamples),
    '',
    '## Verdict',
    '',
    '```',
    renderChecks(input.all),
    '```',
    '',
    `Server reconciliation: ${JSON.stringify(input.server)}`,
    '',
    '## What this proves and what it does not',
    '',
    'Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.',
    'Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------------------------- main

function parseScenarios(): ScenarioName[] {
  const target = process.argv.slice(2).find((a) => !a.startsWith('--') && a !== 'chaos');
  if (target === undefined || target === 'all')
    return ['kill-replica', 'replica-down', 'restart-stack'];
  if (
    target === 'kill-replica' ||
    target === 'replica-down' ||
    target === 'restart-stack' ||
    target === 'steady'
  )
    return [target];
  throw new Error(
    `unknown chaos scenario "${target}" (kill-replica | replica-down | restart-stack | steady | all)`,
  );
}

async function main(): Promise<void> {
  const scenarios = parseScenarios();
  mkdirSync(evidenceDir, { recursive: true });
  console.log(
    `T17 chaos under load${args.isNaive ? ' (NAIVE, must fail)' : ''}: ${JSON.stringify({ scenarios, ...args })}`,
  );
  if (args.up) {
    console.log('bringing up the stack (infra/dev/docker-compose.stack.yml)');
    await compose(['up', '-d', '--build', '--wait', '--wait-timeout', '300'], 900_000);
  }
  let allPassed = true;
  try {
    if (args.isNaive) {
      await sqlFile(path.join(import.meta.dirname, 'naive-settle.sql'));
      console.log(
        'NAIVE: wallet_settle replaced by naive-settle.sql (no idempotency claim, no terminal-state guard)',
      );
    }
    for (const name of scenarios) {
      const outcome = await runScenario(name);
      const file = `${stampNow()}-T17-${name}${args.isNaive ? '-naive' : ''}-${outcome.passed ? 'pass' : 'FAIL'}.md`;
      writeFileSync(path.join(evidenceDir, file), outcome.report);
      console.log(`saved ${file}`);
      allPassed &&= outcome.passed;
    }
  } finally {
    if (!args.keep) {
      await compose(['down', '-v'], 300_000);
      console.log('stack down (volumes removed)');
    }
  }
  console.log(allPassed ? '\nCHAOS PASSED: nothing lost, nothing duplicated' : '\nCHAOS FAILED');
  process.exitCode = allPassed ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
