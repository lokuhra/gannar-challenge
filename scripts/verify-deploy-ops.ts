// T166: checks the deploy's "idempotent ops scripts" step (infra/prod/bosgame/run-ops.sh) against the dev Postgres
// (infra/dev), in a throwaway database. It touches no server: no BOSGAME, no compose project of the stack.
// Usage: node scripts/verify-deploy-ops.ts   (host Node + Git Bash + Docker; start `docker compose -f infra/dev/docker-compose.yml up -d` first)
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PG = 'gannar-dev-postgres-1';
const database = `t166_${String(Date.now())}`;
const OPS_DIR = 'apps/api/db/ops';
const RUN_OPS = 'infra/prod/bosgame/run-ops.sh';

function run(cmd: string, args: string[], input?: string): { status: number; out: string } {
  const r = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
}
const psql = (sql: string): string => {
  const r = run(
    'docker',
    ['exec', '-i', PG, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'gannar', '-d', database, '-tA'],
    sql,
  );
  if (r.status !== 0) throw new Error(r.out);
  return r.out.trim();
};
// The same psql command shape deploy.sh passes (compose exec -T postgres psql ...), pointed at the dev container.
const step = (opsDir: string): { status: number; out: string } =>
  run('bash', [
    RUN_OPS,
    opsDir,
    'docker',
    'exec',
    '-i',
    PG,
    'psql',
    '-U',
    'gannar',
    '-d',
    database,
  ]);

let checks = 0;
function expect(label: string, actual: unknown, wanted: unknown): void {
  checks += 1;
  if (String(actual) !== String(wanted))
    throw new Error(`${label}: got ${String(actual)}, wanted ${String(wanted)}`);
  console.log(`ok   ${label}: ${String(actual)}`);
}
const state = (): string =>
  psql(
    `SELECT version || '|' || coalesce(rules->'limits'->'minOdds'->>'live', 'none') || '|' || (SELECT count(*) FROM rule_audit WHERE reason LIKE 'T164%') FROM active_rule_set`,
  );

const scratch = mkdtempSync(path.join(tmpdir(), 'verify-deploy-ops-'));
let failure: unknown;
try {
  run('docker', [
    'exec',
    PG,
    'psql',
    '-U',
    'gannar',
    '-d',
    'postgres',
    '-c',
    `CREATE DATABASE ${database}`,
  ]);
  // Some migrations read the runner's own table; node-pg-migrate would have created it.
  psql(
    'CREATE TABLE pgmigrations (id serial PRIMARY KEY, name varchar(255) NOT NULL, run_on timestamp NOT NULL DEFAULT now())',
  );
  const dir = 'apps/api/db/migrations';
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    psql(readFileSync(path.join(dir, file), 'utf8').split('-- Down Migration')[0] ?? '');
  }
  const [v0 = '0', floor0 = 'none'] = state().split('|');
  const next = String(Number(v0) + 1);
  const raised = String(Number(v0) + 2);
  console.log(`start: rule set v${v0}, live floor ${floor0}`);

  const first = step(OPS_DIR);
  expect('first run exits 0', first.status, 0);
  expect('first run runs live-min-odds.sql', first.out.includes('live-min-odds.sql'), true);
  expect('first run publishes one version, floor 1.05, one audit row', state(), `${next}|1.05|1`);

  const second = step(OPS_DIR);
  expect('second run exits 0', second.status, 0);
  expect('second run changes nothing and writes no second audit row', state(), `${next}|1.05|1`);

  // An operator publishes a higher floor from the back office (rule sets are append-only: a new version).
  psql(
    `INSERT INTO rule_sets (version, rules, published_by, reason) SELECT version + 1, jsonb_set(rules, '{limits,minOdds,live}', '"1.20"'), 'operator', 'raised by hand' FROM active_rule_set`,
  );
  const third = step(OPS_DIR);
  expect('run over an operator-raised floor exits 0', third.status, 0);
  expect(
    'an operator-raised floor (1.20) is never lowered, no new version',
    state(),
    `${raised}|1.20|1`,
  );

  // T164d: no live value and a base above the policy floor: live = base, never looser than base.
  psql(
    `INSERT INTO rule_sets (version, rules, published_by, reason) SELECT version + 1, jsonb_set(rules #- '{limits,minOdds,live}', '{limits,minOdds,base}', '"1.20"'), 'operator', 'base raised, no live' FROM active_rule_set`,
  );
  expect('run over a base above the floor exits 0', step(OPS_DIR).status, 0);
  const fromBase = `${String(Number(v0) + 4)}|1.20|2`;
  expect('with no live value, live is written as the higher base', state(), fromBase);
  expect('run again exits 0', step(OPS_DIR).status, 0);
  expect('and it changes nothing', state(), fromBase);

  // A failing script must fail the step with a clear message (deploy.sh then stops before traffic is served).
  writeFileSync(path.join(scratch, 'idempotent.list'), '# broken on purpose\nbroken.sql\n');
  writeFileSync(path.join(scratch, 'broken.sql'), 'SELECT * FROM table_that_does_not_exist;\n');
  const broken = step(scratch);
  expect('a failing script makes the step exit non-zero', broken.status !== 0, true);
  expect('the failure names the script', broken.out.includes('ops script broken.sql failed'), true);
  writeFileSync(path.join(scratch, 'idempotent.list'), '../../etc/passwd\n');
  expect('a path in the list is refused', step(scratch).status !== 0, true);
  console.log(`verify-deploy-ops: ${String(checks)} checks passed`);
} catch (error) {
  failure = error;
} finally {
  rmSync(scratch, { recursive: true, force: true });
  run('docker', [
    'exec',
    PG,
    'psql',
    '-U',
    'gannar',
    '-d',
    'postgres',
    '-c',
    `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`,
  ]);
}
if (failure) {
  console.error(
    `verify-deploy-ops FAILED: ${failure instanceof Error ? failure.message : 'unknown error'}`,
  );
  process.exit(1);
}
