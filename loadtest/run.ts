// Runs the k6 load scenarios in the pinned k6 container and checks reconciliation after each one.
// Usage: node loadtest/run.ts chaos [kill-replica|restart-stack|all]  (T17, see chaos/chaos-load.ts)
//        node loadtest/run.ts public --url https://host [--rate N/min] [--duration 3m]  (T61, public-run.ts)
//        node loadtest/run.ts all|<scenario> [--rate N | --scale 0.05] [--duration 30s|5m]
//   env: PROVIDER_KEY (required), API_URL (default http://127.0.0.1:8080),
//        OPERATOR_USER / OPERATOR_PASSWORD (back-office login, when the API guards reconciliation),
//        BACKOFFICE_URL (back office host of a deployed site: login and reconciliation go through it)
// Writes <stamp>-T16-<scenario>-summary.json and .md to docs/test-evidence/. Exit code 1 when a
// threshold is crossed or reconciliation is not clean. Runs on the host Node (no dependencies);
// k6 itself only ever runs in Docker (conventions/09).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  K6_IMAGE,
  SCENARIOS,
  CONTAINER_FORMAT,
  describeTarget,
  effectiveRate,
  containerUrl,
  parseArgs,
  parseContainers,
  reconciliationClean,
  renderMarkdown,
  runPassed,
  type RunArgs,
  type RunReport,
  type Summary,
} from './k6/src/report.ts';
import { fetchReconciliation, type ReconciliationTarget } from './k6/src/reconciliation.ts';

const THRESHOLDS_CROSSED = 99;
const root = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.join(root, 'docs', 'test-evidence');

function env(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

function reconciliationTarget(apiUrl: string): ReconciliationTarget {
  const backofficeUrl = env('BACKOFFICE_URL');
  const user = env('OPERATOR_USER');
  const password = env('OPERATOR_PASSWORD');
  return {
    apiUrl,
    ...(backofficeUrl === undefined ? {} : { backofficeUrl }),
    ...(user === undefined ? {} : { user }),
    ...(password === undefined ? {} : { password }),
  };
}

function runK6(scenario: string, settings: Record<string, string>, prefix: string): number {
  const environment = Object.entries({ ...settings, EVIDENCE_PREFIX: prefix }).flatMap(
    ([name, value]) => ['-e', `${name}=${value}`],
  );
  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--add-host',
      'host.docker.internal:host-gateway',
      '-v',
      `${path.join(root, 'loadtest', 'k6', 'src')}:/scripts:ro`,
      '-v',
      `${evidenceDir}:/out`,
      ...environment,
      K6_IMAGE,
      'run',
      '--quiet',
      `/scripts/${scenario}.ts`,
    ],
    { stdio: 'inherit' },
  );
  return result.status ?? 1;
}

async function runScenario(
  scenario: string,
  options: RunArgs,
  apiUrl: string,
  providerKey: string,
): Promise<boolean> {
  const info = SCENARIOS.find((s) => s.name === scenario);
  if (info === undefined) throw new Error(`unknown scenario ${scenario}`);
  const startedAt = new Date().toISOString();
  const prefix = `${startedAt.replace(/[-:]/g, '').slice(0, 13)}-T16-${scenario}`;
  const rate = effectiveRate(info, options);
  const duration = options.duration ?? info.defaultDuration;
  // Read before the run: what is listening now, so the note says what the load really hit.
  const containers = spawnSync('docker', ['ps', '--format', CONTAINER_FORMAT], {
    encoding: 'utf8',
  }).stdout;
  const target = describeTarget(apiUrl, parseContainers(containers));
  const before = await fetchReconciliation(reconciliationTarget(apiUrl));
  console.log(
    `\n== ${scenario}: rate ${String(rate)} ${info.unit}, ${duration}; reconciliation before: ${before?.status ?? 'unreadable'}`,
  );

  const code = runK6(
    scenario,
    {
      API_URL: containerUrl(apiUrl),
      PROVIDER_KEY: providerKey,
      RUN_ID: Date.now().toString(36),
      LOAD_RATE: String(rate),
      LOAD_DURATION: duration,
    },
    prefix,
  );
  const summaryFile = path.join(evidenceDir, `${prefix}-summary.json`);
  if (code !== 0 && code !== THRESHOLDS_CROSSED) {
    console.error(`k6 failed to run (exit ${String(code)})`);
    return false;
  }
  const summary = JSON.parse(readFileSync(summaryFile, 'utf8')) as Summary;
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8',
    cwd: root,
  }).stdout.trim();
  const report: RunReport = {
    scenario,
    commit,
    startedAt,
    params: { rate, duration, apiUrl },
    target,
    summary,
    reconciliation: await fetchReconciliation(reconciliationTarget(apiUrl)),
  };
  writeFileSync(path.join(evidenceDir, `${prefix}.md`), renderMarkdown(report));
  console.log(
    `reconciliation after: ${report.reconciliation?.status ?? 'unreadable'} (clean: ${String(reconciliationClean(report.reconciliation))}); saved ${prefix}.md`,
  );
  return runPassed(report);
}

async function main(): Promise<void> {
  // T17: `chaos [kill-replica|restart-stack|all] [--naive] ...` is its own program (it owns the stack).
  if (process.argv[2] === 'chaos') {
    const chaos = spawnSync(
      process.execPath,
      [path.join(import.meta.dirname, 'chaos', 'chaos-load.ts'), ...process.argv.slice(3)],
      { stdio: 'inherit' },
    );
    process.exitCode = chaos.status ?? 1;
    return;
  }
  // T61: `public --url https://host [--rate N] [--duration 3m]` loads the public URL as a browser does (no key).
  if (process.argv[2] === 'public') {
    const publicRun = spawnSync(
      process.execPath,
      [path.join(import.meta.dirname, 'public-run.ts'), ...process.argv.slice(3)],
      { stdio: 'inherit' },
    );
    process.exitCode = publicRun.status ?? 1;
    return;
  }
  const args = parseArgs(process.argv.slice(2));
  const providerKey = env('PROVIDER_KEY');
  if (providerKey === undefined) throw new Error('PROVIDER_KEY is required');
  mkdirSync(evidenceDir, { recursive: true });
  const apiUrl = env('API_URL') ?? 'http://127.0.0.1:8080';
  let allPassed = true;
  for (const scenario of args.scenarios) {
    const passed = await runScenario(scenario, args, apiUrl, providerKey);
    allPassed &&= passed;
  }
  console.log(allPassed ? '\nALL SCENARIOS PASSED' : '\nSOME SCENARIOS FAILED');
  process.exitCode = allPassed ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
