// Runs a command N times and stops at the first failure: node scripts/repeat.ts <times> -- <command...>
import { spawnSync } from 'node:child_process';

const sep = process.argv.indexOf('--');
const times = Number(process.argv[2]);
const [command, ...args] = process.argv.slice(sep + 1);
if (!Number.isInteger(times) || times < 1 || sep < 0 || !command) {
  console.error('usage: node scripts/repeat.ts <times> -- <command...>');
  process.exit(2);
}
const total = String(times);
for (let run = 1; run <= times; run++) {
  const label = `${String(run)}/${total}`;
  const started = Date.now();
  console.log(`=== run ${label} started ${new Date(started).toISOString()}`);
  const result = spawnSync(command, args, { stdio: 'inherit', shell: true });
  const seconds = String(Math.round((Date.now() - started) / 1000));
  if (result.status !== 0) {
    console.log(`=== run ${label} FAILED (exit ${String(result.status)}) after ${seconds}s`);
    process.exit(result.status ?? 1);
  }
  console.log(`=== run ${label} green in ${seconds}s`);
}
console.log(`=== ${total}/${total} consecutive runs green`);
