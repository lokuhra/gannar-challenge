// Runs the public-URL load test (T61) in the pinned k6 container: `node loadtest/run.ts public --url https://host`.
//   node loadtest/run.ts public --url https://gannar.sealwise.org [--rate 60] [--duration 3m]
// --rate is iterations per minute (5 requests each); it is refused above 80% of the per-address limit of the web
// replicas. Needs Docker and no secret: it signs in as the fixed demo accounts. Run it from a machine outside the
// home network and save docs/test-evidence/<stamp>-T61-public-load.{md,summary.json}; see docs/public-load-test.md.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { K6_IMAGE, failedThresholds, type Summary } from './k6/src/report.ts';
import { publicPlan, parsePublicArgs } from './k6/src/public-plan.ts';

const THRESHOLDS_CROSSED = 99;
const root = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.join(root, 'docs', 'test-evidence');

function count(summary: Summary, metric: string): number {
  return summary.metrics[metric]?.values['count'] ?? 0;
}

interface RunInfo {
  readonly url: string;
  readonly rate: number;
  readonly duration: string;
  readonly startedAt: string;
}

function note(summary: Summary, run: RunInfo): string {
  const { url, rate, duration, startedAt } = run;
  const failed = failedThresholds(summary);
  const requests = summary.metrics['http_reqs']?.values;
  const rows = Object.entries(summary.metrics)
    .filter(([name]) => name.startsWith('http_req_duration{endpoint:'))
    .map(([name, data]) => {
      const v = data.values;
      const endpoint = name.slice('http_req_duration{endpoint:'.length, -1);
      return `| ${endpoint} | ${(v['med'] ?? 0).toFixed(0)} | ${(v['p(95)'] ?? 0).toFixed(0)} | ${(v['p(99)'] ?? 0).toFixed(0)} | ${(v['max'] ?? 0).toFixed(0)} |`;
    });
  return [
    '# k6 run: public-load',
    '',
    `**${failed.length === 0 ? 'PASS' : 'FAIL'}** - started ${startedAt}.`,
    '',
    `- Target: \`${url}\`; ${String(rate)} iterations a minute (5 requests each); ${duration}.`,
    `- Requests: ${String(requests?.['count'] ?? 0)} (${(requests?.['rate'] ?? 0).toFixed(1)}/s).`,
    `- Thresholds crossed: ${failed.length === 0 ? 'none' : failed.map((f) => `\`${f.metric}\` ${f.expression}`).join('; ')}.`,
    `- Unexpected errors: ${String(count(summary, 'unexpected_errors'))}; 429 refusals: ${String(count(summary, 'rate_limited'))}.`,
    `- Bets accepted: ${String(count(summary, 'bets_accepted'))}; rejected by the risk engine or the BFF: ${String(count(summary, 'bets_rejected'))}; iterations with no upcoming match: ${String(count(summary, 'no_upcoming_match'))}.`,
    '',
    '| endpoint | p50 ms | p95 ms | p99 ms | max ms |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    '**Does not prove:** the 1,000 req/s of the provider API (one address cannot exceed the BFF limit), money consistency (read the back-office reconciliation after the run), or the path of a reviewer from another country (the latency is that of this source machine).',
    '',
  ].join('\n');
}

const args = parsePublicArgs(process.argv.slice(2));
const plan = publicPlan(args.ratePerMinute, 0);
console.log(
  `public load: ${args.url}, ${String(args.ratePerMinute)} iterations/min (${plan.requestsPerSecond.toFixed(1)} req/s, ${(plan.limitShare * 100).toFixed(0)}% of the per-replica limit), ${args.duration}`,
);
mkdirSync(evidenceDir, { recursive: true });
const startedAt = new Date().toISOString();
const prefix = `${startedAt.replace(/[-:]/g, '').slice(0, 13)}-T61-public-load`;
const environment = Object.entries({
  BASE_URL: args.url,
  LOAD_RATE: String(args.ratePerMinute),
  LOAD_DURATION: args.duration,
  EVIDENCE_PREFIX: prefix,
}).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
const result = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '-v',
    `${path.join(root, 'loadtest', 'k6', 'src')}:/scripts:ro`,
    '-v',
    `${evidenceDir}:/out`,
    ...environment,
    K6_IMAGE,
    'run',
    '--quiet',
    '/scripts/public-load.ts',
  ],
  { stdio: 'inherit' },
);
const code = result.status ?? 1;
if (code !== 0 && code !== THRESHOLDS_CROSSED) {
  console.error(`k6 failed to run (exit ${String(code)})`);
  process.exitCode = 1;
} else {
  const summary = JSON.parse(
    readFileSync(path.join(evidenceDir, `${prefix}-summary.json`), 'utf8'),
  ) as Summary;
  writeFileSync(
    path.join(evidenceDir, `${prefix}.md`),
    note(summary, {
      url: args.url,
      rate: args.ratePerMinute,
      duration: args.duration,
      startedAt,
    }),
  );
  console.log(`saved ${prefix}.md and ${prefix}-summary.json in docs/test-evidence/`);
  process.exitCode = failedThresholds(summary).length === 0 ? 0 : 1;
}
