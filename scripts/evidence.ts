// Runs a command and saves its full output as a test evidence file under docs/test-evidence/.
// Usage: node scripts/evidence.ts <task-id> <name> -- <command> [args...]
// Example: node scripts/evidence.ts T07 idempotency -- scripts\pnpm.cmd --filter api test idempotency
// The file records: command, UTC timestamp, git commit, exit code and the complete output.
// Exit code of this script = exit code of the command, so loops can use it as backpressure.
// Runs on the host Node 24 with native type stripping (no build step, no dependencies).
import { spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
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
const output: string = `${result.stdout}${result.stderr}`;

const directory = path.join('docs', 'test-evidence');
mkdirSync(directory, { recursive: true });
const stamp = startedAt.replace(/[-:]/g, '').slice(0, 13);
const file = path.join(
  directory,
  `${stamp}-${taskId}-${name}-${exitCode === 0 ? 'pass' : 'FAIL'}.txt`,
);
writeFileSync(
  file,
  `command:   ${[command, ...args].join(' ')}\ntimestamp: ${startedAt}\ncommit:    ${commit}\nexit code: ${exitCode.toString()}\n${'-'.repeat(60)}\n${output}`,
);
// The file keeps everything; the console gets a short digest so agents do not spend tokens on full logs.
// EVIDENCE_FULL=1 prints the whole output as before.
const TAIL_LINES = exitCode === 0 ? 15 : 60;
const MAX_FAILURE_LINES = 80;
const FAILURE_PATTERN = /(FAIL|✗|×|Error|error TS|ERR_|AssertionError|expected|threshold|crossed)/;

function digest(text: string): string {
  const lines = stripVTControlCharacters(text).split('\n');
  const tail = lines.slice(-TAIL_LINES);
  if (exitCode === 0) {
    return tail.join('\n');
  }
  const failures = lines.filter((line) => FAILURE_PATTERN.test(line)).slice(0, MAX_FAILURE_LINES);
  return [
    `[evidence] failure lines (first ${String(MAX_FAILURE_LINES)}):`,
    ...failures,
    `[evidence] last ${String(TAIL_LINES)} lines:`,
    ...tail,
  ].join('\n');
}

process.stdout.write(process.env.EVIDENCE_FULL === '1' ? output : `${digest(output)}\n`);
console.error(
  `\n[evidence] saved ${file} (${String(output.split('\n').length)} lines; grep it for details instead of printing it whole)`,
);
process.exit(exitCode);
