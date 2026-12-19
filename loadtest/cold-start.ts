// Cold-start experiment of hot-event (T95): N times, a fresh stack (`down -v`, `up`, K = 8) and a
// short full-rate run, printing the first seconds of the timeline and the dropped iterations. The
// runs are shorter than the hold TTL, so no expiry is involved. It DELETES the infra/dev stack data.
// Usage: node loadtest/cold-start.ts [cycles] [duration]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const compose = ['compose', '-f', 'infra/dev/docker-compose.stack.yml'];

function docker(args: string[], input?: Buffer): void {
  const result = spawnSync('docker', [...compose, ...args], {
    cwd: root,
    input,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
}

const cycles = Number(process.argv[2] ?? 3);
const duration = process.argv[3] ?? '10s';
const shardSql = readFileSync(path.join(root, 'apps/api/db/ops/shard-event-liability.sql'));

for (let cycle = 1; cycle <= cycles; cycle += 1) {
  docker(['down', '-v']);
  docker(['up', '-d', '--wait', '--wait-timeout', '300']);
  docker(
    ['exec', '-T', 'postgres', 'psql', '-U', 'gannar', '-d', 'gannar', '-v', 'ON_ERROR_STOP=1'],
    shardSql,
  );
  const run = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, 'timeline.ts'), 'hot-event', '--duration', duration],
    { cwd: root, encoding: 'utf8' },
  );
  const rows = run.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((row) => row.length === 9 && row.every((cell) => !Number.isNaN(cell)));
  const dropped = rows.reduce((sum, row) => sum + (row[2] ?? 0), 0);
  console.log(`== cycle ${String(cycle)}: dropped ${String(dropped)} in ${duration}`);
  console.log('second  requests  dropped  vus_max  vus  p50_ms  p99_ms  max_ms  blocked_ms');
  // Second -1 is the partial first second of k6. Every second with a drop is printed.
  for (const row of rows.filter((r) => (r[0] ?? 0) <= 3 || (r[2] ?? 0) > 0)) {
    console.log(row.map((cell) => String(cell).padStart(7)).join(' '));
  }
}
docker(['down', '-v']);
