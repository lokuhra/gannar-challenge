// React quality gate (conventions/14): fails when apps/web scores below the bar or has any react-doctor error.
// Runs from the pre-push hook (.githooks/pre-push) and from CI. Host Node, no dependencies; react-doctor itself
// runs in the dev container on Windows (scripts\pnpm.cmd, conventions/09) and through pnpm elsewhere (CI).
//
//   node scripts/check-react-doctor.ts [--min 98]
import { spawnSync } from 'node:child_process';

const REACT_DOCTOR = 'react-doctor@0.9.23';
const TARGET = 'apps/web';
const args = process.argv.slice(2);
const minIndex = args.indexOf('--min');
const min = minIndex >= 0 ? Number(args[minIndex + 1]) : 98;

const doctorArgs = ['dlx', REACT_DOCTOR, TARGET, '--verbose', '--no-ami'];
const result =
  process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `scripts\\pnpm.cmd ${doctorArgs.join(' ')}`], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
    : spawnSync('pnpm', doctorArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// eslint-disable-next-line no-control-regex -- strips the ANSI colours of the report
const output = `${result.stdout}\n${result.stderr}`.replace(/\u001b\[[0-9;]*m/g, '');
const score = /Score:\s*(\d+)\s*\/\s*100/.exec(output)?.[1];
const errors = /(\d+)\s+errors?\b/.exec(output)?.[1] ?? '0';
if (score === undefined) {
  console.error(output);
  console.error('react-doctor gate: could not read the score (see the output above).');
  process.exit(1);
}
const ok = Number(score) >= min && Number(errors) === 0;
if (!ok) console.error(output);
console.log(
  `react-doctor gate: ${TARGET} score ${score}/100 (min ${String(min)}), errors ${errors} -> ${ok ? 'PASS' : 'FAIL'}`,
);
if (!ok)
  console.log('Fix the findings above (conventions/14-react-quality.md); the push is blocked.');
process.exit(ok ? 0 : 1);
