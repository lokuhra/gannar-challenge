// Code quality gate (conventions/14): blocks a push (.githooks/pre-push) and fails CI when
//   - apps/web has any react-doctor finding (error or warning), and
//   - apps/api scores below 98 in nestjs-doctor or has any error.
// Both run offline: react-doctor only computes its 0-100 score through a remote API, so it runs with
// --no-telemetry and the bar is "zero findings" (stricter than >= 98); nestjs-doctor scores locally.
// Versions are pinned (conventions/05). Host Node, no dependencies; on Windows the tools run in the dev
// container (scripts\pnpm.cmd, conventions/09), elsewhere (CI) through pnpm.
//
//   node scripts/check-quality.ts [react|nest]   (both when omitted)
import { spawnSync } from 'node:child_process';

const MIN_NEST_SCORE = 98;
const CHECKS = {
  react: [
    'dlx',
    'react-doctor@0.9.23',
    'apps/web',
    '--verbose',
    '--no-telemetry',
    '--blocking',
    'warning',
  ],
  nest: [
    'dlx',
    'nestjs-doctor@0.9.10',
    'apps/api',
    '--verbose',
    '--no-telemetry',
    '--blocking',
    'error',
    '--min-score',
    String(MIN_NEST_SCORE),
  ],
} as const;
type CheckName = keyof typeof CHECKS;

function runPnpm(args: readonly string[]): number {
  const result =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `scripts\\pnpm.cmd ${args.join(' ')}`], {
          stdio: 'inherit',
        })
      : spawnSync('pnpm', args, { stdio: 'inherit' });
  return result.status ?? 1;
}

const requested = process.argv[2];
const names: CheckName[] =
  requested === 'react' || requested === 'nest' ? [requested] : ['react', 'nest'];
const failed: CheckName[] = [];
for (const name of names) {
  const status = runPnpm(CHECKS[name]);
  console.log(`quality gate: ${name} -> ${status === 0 ? 'PASS' : 'FAIL'}`);
  if (status !== 0) failed.push(name);
}
if (failed.length > 0) {
  console.log(
    `quality gate FAILED (${failed.join(', ')}): fix the findings above, see conventions/14-code-quality-doctors.md. The push is blocked.`,
  );
  process.exit(1);
}
console.log('quality gate: all checks passed');
