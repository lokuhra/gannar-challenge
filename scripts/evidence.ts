// Runs a command and saves its full output as a test evidence file under docs/test-evidence/.
// Usage: node scripts/evidence.ts <task-id> <name> -- <command> [args...]
// Example: node scripts/evidence.ts T07 idempotency -- scripts\pnpm.cmd --filter api test idempotency
// The file records: command, UTC timestamp, git commit, exit code and the complete output.
// Exit code of this script = exit code of the command, so loops can use it as backpressure.
// Runs on the host Node 24 with native type stripping (no build step, no dependencies).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const separator = process.argv.indexOf('--');
if (separator < 4) {
  console.error('Usage: node scripts/evidence.ts <task-id> <name> -- <command> [args...]');
  process.exit(2);
}
const [taskId = '', name = ''] = process.argv.slice(2, separator);
const [command = '', ...args] = process.argv.slice(separator + 1);
if (!/^[A-Za-z0-9_-]+$/.test(taskId) || !/^[A-Za-z0-9_-]+$/.test(name)) {
  console.error('task-id and name may only contain letters, digits, "-" and "_".');
  process.exit(2);
}

const result = spawnSync(command, args, {
  encoding: 'utf8',
  shell: true,
  maxBuffer: 256 * 1024 * 1024,
});
const commit =
  spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim() ||
  'no-commit';
const startedAt = new Date().toISOString();
const exitCode = result.status ?? 1;
const output: string = `${result.stdout ?? ''}${result.stderr ?? ''}`;

const directory = path.join('docs', 'test-evidence');
mkdirSync(directory, { recursive: true });
const stamp = startedAt.replace(/[-:]/g, '').slice(0, 13);
const file = path.join(
  directory,
  `${stamp}-${taskId}-${name}-${exitCode === 0 ? 'pass' : 'FAIL'}.txt`,
);
writeFileSync(
  file,
  `command:   ${[command, ...args].join(' ')}\ntimestamp: ${startedAt}\ncommit:    ${commit}\nexit code: ${exitCode}\n${'-'.repeat(60)}\n${output}`,
);
process.stdout.write(output);
console.error(`\n[evidence] saved ${file}`);
process.exit(exitCode);
