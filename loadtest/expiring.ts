// The T95 scenario, repeatable (T97): `hot-event` leaves its holds undebited, so they expire 120 s
// later. A second run starts exactly then and is measured while the expiry job releases the first
// run's holds; afterwards it waits for the backlog to drain and prints how late the holds were
// released. Usage (stack of infra/dev up and fresh): node loadtest/expiring.ts [--runs-apart 120]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const at = process.argv.indexOf('--runs-apart');
const RUNS_APART_S = at > 0 ? Number(process.argv[at + 1]) : 120;
const DRAIN_POLL_MS = 5_000;
const DRAIN_LIMIT_MS = 600_000;

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function query(sql: string): string {
  const args = ['exec', 'gannar-stack-postgres-1', 'psql', '-U', 'gannar', '-d', 'gannar', '-tAc'];
  const run = spawnSync('docker', [...args, sql], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout.trim();
}

function hotEvent(label: string): number {
  console.log(`\n== ${label}: hot-event at ${new Date().toISOString()}`);
  const run = spawnSync('node', [path.join(root, 'loadtest', 'run.ts'), 'hot-event'], {
    stdio: 'inherit',
    env: {
      PROVIDER_KEY: 'gannar-stack-provider-key-dev-0001',
      OPERATOR_USER: 'operator',
      OPERATOR_PASSWORD: 'operator-demo',
      ...process.env,
    },
  });
  return run.status ?? 1;
}

const DUE = "SELECT count(*) FROM bets WHERE state = 'RESERVED' AND expires_at <= now()";

/** A fresh stack starts with K = 1; production runs K = 8 (D142), and so does this measurement. */
function shardEventLiability(): void {
  const script = readFileSync(
    path.join(root, 'apps', 'api', 'db', 'ops', 'shard-event-liability.sql'),
    'utf8',
  );
  const run = spawnSync(
    'docker',
    ['exec', '-i', 'gannar-stack-postgres-1', 'psql', '-U', 'gannar', '-d', 'gannar', '-q'],
    { encoding: 'utf8', input: script },
  );
  if (run.status !== 0) throw new Error(run.stderr);
  const shards = query(
    "SELECT rules->>'eventLiabilityShards' FROM rule_sets ORDER BY version DESC LIMIT 1",
  );
  console.log(`event liability shards: ${shards}`);
  if (shards !== '8') throw new Error('expected K = 8');
}

async function main(): Promise<void> {
  shardEventLiability();
  const started = Date.now();
  hotEvent('run 1 (creates the holds)');
  await sleep(Math.max(0, started + RUNS_APART_S * 1_000 - Date.now()));
  console.log(`due holds before run 2: ${query(DUE)}`);
  const exitCode = hotEvent('run 2 (measured: holds expire during it)');
  console.log(`due holds after run 2: ${query(DUE)}`);

  // Run 2's own holds become due up to 120 s after it ended.
  const deadline = Date.now() + DRAIN_LIMIT_MS;
  const pending = "SELECT count(*) FROM bets WHERE state = 'RESERVED'";
  while (query(pending) !== '0' && Date.now() < deadline) await sleep(DRAIN_POLL_MS);
  console.log(`reserved bets left: ${query(pending)}`);
  console.log(
    `release delay after the TTL (s), p50 / p99 / max: ${query(
      `SELECT string_agg(round(q::numeric, 1)::text, ' / ') FROM unnest((
         SELECT percentile_cont(ARRAY[0.5, 0.99, 1]) WITHIN GROUP
           (ORDER BY extract(epoch FROM expired_at - expires_at))
         FROM bets WHERE state = 'EXPIRED')) AS q`,
    )}`,
  );
  process.exitCode = exitCode;
}

await main();
