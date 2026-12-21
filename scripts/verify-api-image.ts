// Builds the API production image, runs it against the dev Postgres (infra/dev) in a throwaway
// database, and checks GET /ready plus one POST /v1/wallet/reserve through the compiled code.
// Usage: node scripts/verify-api-image.ts   (host Node, no dependencies; Docker only)
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PG = 'gannar-dev-postgres-1';
const suffix = String(Date.now());
const database = `t04a_${suffix}`;
const container = `gannar-api-t04a-${suffix}`;
const image = `gannar-api:t04a-${suffix}`;
const key = 'verify-image-provider-key-0123456789';
const port = 3910;

function run(cmd: string, args: string[], input?: string): string {
  const result = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}
const psql = (db: string, sql: string): string =>
  run('docker', ['exec', '-i', PG, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'gannar', '-d', db], sql);

let failure: unknown;
try {
  console.log(`build ${image}`);
  run('docker', ['build', '-f', 'apps/api/Dockerfile', '-t', image, '.']);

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
  // The SQL is applied by hand here, so create the runner's table first: a migration revokes on it.
  psql(
    database,
    'CREATE TABLE pgmigrations (id serial PRIMARY KEY, name varchar(255) NOT NULL, run_on timestamp NOT NULL)',
  );
  const dir = 'apps/api/db/migrations';
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const up = readFileSync(path.join(dir, file), 'utf8').split('-- Down Migration')[0] ?? '';
    psql(database, up);
  }
  psql(
    database,
    `INSERT INTO players (player_id, display_name) VALUES ('P-1', 'p');
     INSERT INTO wallets (player_id, currency, opening_balance, balance) VALUES ('P-1', 'USD', 10000, 10000);`,
  );

  run('docker', [
    'run',
    '-d',
    '--name',
    container,
    '-p',
    `127.0.0.1:${String(port)}:3000`,
    '-e',
    `DATABASE_URL=postgres://gannar:gannar_dev@host.docker.internal:5440/${database}`,
    '-e',
    // Production requires the back-office login too; this smoke check never calls its routes.
    `BACKOFFICE_DATABASE_URL=postgres://gannar:gannar_dev@host.docker.internal:5440/${database}`,
    '-e',
    `PROVIDER_API_KEY=${key}`,
    '-e',
    `DEMO_RESULT_SECRET=${key}`,
    image,
  ]);

  const base = `http://127.0.0.1:${String(port)}`;
  let ready = 0;
  for (let attempt = 0; attempt < 30 && ready !== 200; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    ready = await fetch(`${base}/ready`).then(
      (r) => r.status,
      () => 0,
    );
  }
  console.log(`/ready -> ${String(ready)}`);
  if (ready !== 200) throw new Error('API did not become ready');

  const response = await fetch(`${base}/v1/wallet/reserve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-provider-key': key },
    body: JSON.stringify({
      reserveId: `R-${suffix}`,
      playerId: 'P-1',
      currency: 'USD',
      stake: '10.00',
      potentialPayout: '20.00',
      selections: [{ eventId: 'E-1', market: 'Match winner', odds: '2.00', isLive: false }],
    }),
  });
  const body = await response.text();
  console.log(`reserve -> ${String(response.status)} ${body}`);
  if (response.status !== 200 && response.status !== 201) throw new Error('reserve failed');
  console.log('OK: compiled API answered /ready and a reserve');
} catch (error) {
  failure = error;
  console.error(String(error));
  spawnSync('docker', ['logs', '--tail', '40', container], { stdio: 'inherit' });
} finally {
  spawnSync('docker', ['rm', '-f', container]);
  spawnSync('docker', [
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
  spawnSync('docker', ['rmi', image]);
}
process.exit(failure === undefined ? 0 : 1);
