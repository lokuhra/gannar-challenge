// Crash durability with 20,000 results (T15, spec 003 CA-8, conventions/04) on the T14 stack:
// Postgres + 3 API replicas + Caddy.
//
//   node loadtest/chaos/crash-mid-batch.ts [--naive] [--bets 20000] [--players 4000]
//        [--duration 60] [--keep] [--no-up]
//
// 1. Brings the stack up (`docker compose ... up -d --build --wait`) unless --no-up.
// 2. Setup: publishes a rule set with a 15 min hold TTL (D116), creates the players, places every
//    bet (reserve) and charges 70% of them (debit). Every one must be accepted/applied.
// 3. Batch: fires one settle per bet (20,000) paced over --duration seconds; 30% of them arrive
//    before their debit (implicit debit, D008) and the late debit follows the answered settle.
//    At 25% of the settles every API replica is SIGKILLed and restarted 6 s later; at 60% Postgres
//    is SIGKILLed and restarted 6 s later. Nothing is retried during the batch.
// 4. Replay: once the stack is healthy, the provider re-sends every unanswered call and every call
//    answered in the 2 s before each kill (it cannot tell those apart from lost ones), with the
//    SAME idempotency keys and payloads, until all are answered.
// 5. Verdict: provider-side checks, wallet-side SQL checks (an assertReconciled-equivalent: ledger
//    vs wallet, no negative balance, one ledger row per bet and kind, payouts exactly once, one
//    stored answer per key, liability back to zero) plus the API's own reconciliation, and the
//    two-sided reconciliation (provider expectation vs wallet, per player).
// 6. `docker compose ... down -v` unless --keep.
//
// --naive replaces wallet_settle with a variant without the idempotency claim and the terminal-
// state guard (naive-settle.sql) on the throwaway database: the verdict must FAIL (red run).
// Exit code 0 only when every check passes. Host Node, no dependencies.
import path from 'node:path';
import {
  buildPlan,
  debitCall,
  reserveCall,
  settleCall,
  type BetPlan,
  type Call,
  type Plan,
} from './plan.ts';
import { DeliveryLog, replay, runBatch, type Delivery } from './provider.ts';
import {
  BASE_URL,
  createPlayers,
  failureReasons,
  httpTransport,
  operatorCookie,
  publishChaosRules,
} from './harness.ts';
import {
  API_SERVICES,
  REPLICA_URLS,
  compose,
  killServices,
  sleep,
  sqlFile,
  startServices,
  waitReady,
} from './stack.ts';
import { allChecks, renderChecks } from './verdict.ts';
import { readWalletSide } from './wallet-side.ts';

const DOWNTIME_MS = 6_000;
const CHECKPOINT_WINDOW_MS = 2_000;

function option(name: string, fallback: number): number {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(process.argv[at + 1]);
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

const args = {
  isNaive: flag('naive'),
  bets: option('bets', 20_000),
  players: option('players', 4_000),
  durationSeconds: option('duration', 60),
  keep: flag('keep'),
  up: !flag('no-up'),
};

/** Setup calls must all succeed: they are the precondition, not what is under test. */
async function runSetup(
  label: string,
  calls: readonly Call[],
  accept: (d: Delivery) => boolean,
): Promise<number> {
  const log = new DeliveryLog();
  await runBatch(log, httpTransport(), calls, { ratePerSecond: Infinity, maxInFlight: 128 });
  const bad = [...log.deliveries.values()].filter((d) => !accept(d));
  if (bad.length > 0) {
    throw new Error(
      `${label}: ${String(bad.length)} not accepted, e.g. ${JSON.stringify(bad[0]?.answer)}`,
    );
  }
  const seconds = log.elapsed() / 1000;
  console.log(
    `${label}: ${String(calls.length)} in ${seconds.toFixed(1)} s (${(calls.length / seconds).toFixed(0)}/s)`,
  );
  return seconds;
}

const answeredWith =
  (field: string, values: readonly string[]) =>
  (delivery: Delivery): boolean =>
    delivery.answer?.kind === 'answered' &&
    delivery.answer.status === 200 &&
    values.includes(String(delivery.answer.body[field]));

interface Kill {
  readonly what: string;
  readonly atMs: number;
  readonly settlesSent: number;
  readonly backAfterMs: number;
}

interface Progress {
  settlesSent: number;
}

async function waitProgress(progress: Progress, target: number): Promise<void> {
  while (progress.settlesSent < target) await sleep(50);
}

/** The two outages, triggered by how many settles have been sent (mid-batch whatever the pace). */
async function chaos(log: DeliveryLog, progress: Progress, total: number): Promise<Kill[]> {
  const kills: Kill[] = [];
  await waitProgress(progress, Math.floor(total * 0.25));
  const apiAt = log.elapsed();
  const apiSent = progress.settlesSent;
  await killServices(API_SERVICES);
  console.log(
    `  t=${(apiAt / 1000).toFixed(1)} s: SIGKILL ${API_SERVICES.join(', ')} (${String(apiSent)} settles sent)`,
  );
  await sleep(DOWNTIME_MS);
  await startServices(API_SERVICES);
  await waitReady(REPLICA_URLS);
  kills.push({
    what: 'all API replicas',
    atMs: apiAt,
    settlesSent: apiSent,
    backAfterMs: log.elapsed() - apiAt,
  });
  console.log(`  t=${(log.elapsed() / 1000).toFixed(1)} s: API replicas back`);

  await waitProgress(progress, Math.floor(total * 0.6));
  const dbAt = log.elapsed();
  const dbSent = progress.settlesSent;
  await killServices(['postgres']);
  console.log(
    `  t=${(dbAt / 1000).toFixed(1)} s: SIGKILL postgres (${String(dbSent)} settles sent)`,
  );
  await sleep(DOWNTIME_MS);
  await startServices(['postgres']);
  await waitReady([...REPLICA_URLS, BASE_URL]);
  kills.push({
    what: 'postgres',
    atMs: dbAt,
    settlesSent: dbSent,
    backAfterMs: log.elapsed() - dbAt,
  });
  console.log(`  t=${(log.elapsed() / 1000).toFixed(1)} s: postgres back, replicas ready`);
  return kills;
}

/** The late debit of an early-settled bet follows its answered settle (out of order, D008). */
function lateDebits(plan: Plan): (delivery: Delivery) => readonly Call[] {
  const byKey = new Map<string, BetPlan>(plan.bets.map((bet) => [settleCall(bet).key, bet]));
  return (delivery) => {
    const bet = byKey.get(delivery.call.key);
    return bet?.isEarlySettle === true ? [debitCall(bet)] : [];
  };
}

async function runCrashBatch(
  plan: Plan,
): Promise<{ log: DeliveryLog; kills: Kill[]; batchSeconds: number }> {
  const log = new DeliveryLog();
  const progress: Progress = { settlesSent: 0 };
  const settles = plan.bets.map(settleCall);
  const chaosDone = chaos(log, progress, settles.length);
  await runBatch(log, httpTransport(), settles, {
    // Late debits share the pace, so the 20,000 settles land within the duration.
    ratePerSecond:
      (settles.length + plan.bets.filter((b) => b.isEarlySettle).length) / args.durationSeconds,
    maxInFlight: 512,
    onSent: (call) => {
      if (call.key.startsWith('SETTLE:')) progress.settlesSent += 1;
    },
    onAnswered: lateDebits(plan),
  });
  const batchSeconds = log.elapsed() / 1000;
  const kills = await chaosDone;
  return { log, kills, batchSeconds };
}

function checkpointWindow(log: DeliveryLog, kills: readonly Kill[]): Delivery[] {
  const keys = new Set<string>();
  const window: Delivery[] = [];
  for (const kill of kills) {
    for (const delivery of log.answeredBetween(kill.atMs - CHECKPOINT_WINDOW_MS, kill.atMs)) {
      if (keys.has(delivery.call.key)) continue;
      keys.add(delivery.call.key);
      window.push(delivery);
    }
  }
  return window;
}

function summarize(log: DeliveryLog, batchSeconds: number, kills: readonly Kill[]): void {
  const all = [...log.deliveries.values()];
  const settles = all.filter((d) => d.call.key.startsWith('SETTLE:'));
  const retried = all.filter((d) => d.attempts > 1 && d.replayAnswers.length === 0);
  // Applied before the crash but the answer never reached the provider: the replay got the stored one.
  const committedUnanswered = retried.filter(
    (d) => d.answer?.kind === 'answered' && d.answer.body['idempotentReplay'] === true,
  ).length;
  console.log(
    `batch: ${String(settles.length)} settles + ${String(all.length - settles.length)} late debits in ` +
      `${batchSeconds.toFixed(1)} s (${(settles.length / batchSeconds).toFixed(0)} settles/s); ` +
      `${String(retried.length)} calls needed a replay to be answered, ${String(committedUnanswered)} of ` +
      'them had been applied before their answer was lost (the replay returned the stored response)',
  );
  for (const kill of kills) {
    console.log(
      `  kill ${kill.what} at ${(kill.atMs / 1000).toFixed(1)} s after ${String(kill.settlesSent)} settles, back in ${(kill.backAfterMs / 1000).toFixed(1)} s`,
    );
  }
  const reasons = [...failureReasons].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`unanswered sends by reason: ${JSON.stringify(Object.fromEntries(reasons))}`);
}

async function execute(): Promise<boolean> {
  const runId = Date.now().toString(36);
  const plan = buildPlan({
    runId,
    playerCount: args.players,
    betCount: args.bets,
    earlyShare: 0.3,
    eventCount: 200,
    seed: 15,
  });
  await waitReady([BASE_URL, ...REPLICA_URLS]);
  if (args.isNaive) {
    await sqlFile(path.join(import.meta.dirname, 'naive-settle.sql'));
    console.log(
      'NAIVE: wallet_settle replaced by naive-settle.sql (no idempotency claim, no terminal-state guard)',
    );
  }
  const cookie = await operatorCookie();
  console.log(
    `run ${runId}: rule set v${String(await publishChaosRules(cookie, 'T15 crash test: holds outlive the batch, the outages and the replay (D116)'))} active on every replica`,
  );
  await createPlayers(plan);
  await runSetup('reserves', plan.bets.map(reserveCall), answeredWith('decision', ['ACCEPTED']));
  const charged = plan.bets.filter((bet) => !bet.isEarlySettle);
  await runSetup('debits', charged.map(debitCall), answeredWith('outcome', ['APPLIED']));

  console.log(
    `crash batch: ${String(plan.bets.length)} settles over ${String(args.durationSeconds)} s, 30% before the debit`,
  );
  const { log, kills, batchSeconds } = await runCrashBatch(plan);
  await waitReady([BASE_URL, ...REPLICA_URLS]);
  const window = checkpointWindow(log, kills);
  const replayed = await replay(log, httpTransport(), window, {
    ratePerSecond: Infinity,
    maxInFlight: 256,
    maxRounds: 20,
    pauseMs: 2_000,
    onAnswered: lateDebits(plan),
  });
  summarize(log, batchSeconds, kills);
  console.log(`replay: ${JSON.stringify(replayed)}`);

  const side = await readWalletSide(plan, BASE_URL, await operatorCookie());
  const checks = allChecks(plan, log, side);
  console.log(`\n${renderChecks(checks)}`);
  return checks.every((c) => c.ok);
}

/** The stack runs only for the test: `down -v` whatever happened (unless --keep). */
async function executeThenTearDown(): Promise<boolean> {
  try {
    return await execute();
  } finally {
    if (!args.keep) {
      await compose(['down', '-v'], 300_000);
      console.log('stack down (volumes removed)');
    }
  }
}

async function main(): Promise<void> {
  console.log(
    `T15 crash-mid-batch${args.isNaive ? ' (NAIVE variant, must fail)' : ''}: ${JSON.stringify(args)}`,
  );
  if (args.up) {
    console.log('bringing up the stack (infra/dev/docker-compose.stack.yml)');
    await compose(['up', '-d', '--build', '--wait', '--wait-timeout', '300'], 900_000);
  }
  const passed = await executeThenTearDown();
  console.log(
    passed ? '\nCRASH TEST PASSED: nothing lost, nothing duplicated' : '\nCRASH TEST FAILED',
  );
  process.exitCode = passed ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
