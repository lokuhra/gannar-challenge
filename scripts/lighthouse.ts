// Lighthouse on the local production build (T179). Usage, with the stack up:
//   docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build --wait
//   node scripts/lighthouse.ts [--runs 3] [--pages /,/live] [--presets mobile,desktop]
// Runs Lighthouse in the Playwright container, inside the network of the stack's load balancer, and
// prints the median of each page and preset. The JSON reports are kept in LIGHTHOUSE_OUT (default:
// <tmp>/gannar-lighthouse). Dependency-free: the same file is the host and the container part.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIGHTHOUSE = 'lighthouse@12.8.2';
const IMAGE = 'mcr.microsoft.com/playwright:v1.65.1-noble';
const NETWORK = 'container:gannar-stack-caddy-1';
const BASE_URL = 'http://localhost:8080';
const VOLUME = 'gn-lighthouse';
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
const METRICS = {
  fcp: 'first-contentful-paint',
  lcp: 'largest-contentful-paint',
  tbt: 'total-blocking-time',
  cls: 'cumulative-layout-shift',
  si: 'speed-index',
} as const;

interface Audit {
  score: number | null;
  scoreDisplayMode: string;
  numericValue?: number;
  displayValue?: string;
}
interface Report {
  categories: Record<string, { score: number; auditRefs: { id: string }[] }>;
  audits: Record<string, Audit>;
  runtimeError?: { message: string };
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const runs = Number(option('runs', '3'));
const pages = option('pages', '/,/live,/login,/backoffice/login').split(',');
const presets = option('presets', 'mobile,desktop').split(',');

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

function chromePath(): string {
  const root = '/ms-playwright';
  const folder = readdirSync(root).find((name) => /^chromium-\d+$/.test(name));
  for (const sub of ['chrome-linux64', 'chrome-linux']) {
    const candidate = `${root}/${folder ?? ''}/${sub}/chrome`;
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Chromium not found in the image');
}

function measure(page: string, preset: string, run: number): Report {
  const file = `/out/${preset}${page.replaceAll('/', '_')}-${String(run)}.json`;
  const result = spawnSync(
    '/lh/node_modules/.bin/lighthouse',
    [
      `${BASE_URL}${page}`,
      '--quiet',
      '--output=json',
      `--output-path=${file}`,
      '--chrome-flags=--headless=new --no-sandbox',
      ...(preset === 'desktop' ? ['--preset=desktop'] : []),
    ],
    { encoding: 'utf8', env: { ...process.env, CHROME_PATH: chromePath() } },
  );
  if (result.status !== 0) throw new Error(`lighthouse failed on ${page}: ${result.stderr}`);
  const report = JSON.parse(readFileSync(file, 'utf8')) as Report;
  if (report.runtimeError) throw new Error(`${page}: ${report.runtimeError.message}`);
  return report;
}

/** Audits of one report that are not at full score, with their display value. */
function openAudits(report: Report): string[] {
  const ids = new Set(
    Object.values(report.categories).flatMap((c) => c.auditRefs.map((a) => a.id)),
  );
  return [...ids].flatMap((id) => {
    const audit = report.audits[id];
    if (!audit || audit.score === null || audit.score >= 1) return [];
    if (audit.scoreDisplayMode === 'informative') return [];
    return [`${id}${audit.displayValue ? ` (${audit.displayValue})` : ''}`];
  });
}

function inside(): void {
  if (!existsSync('/lh/node_modules/.bin/lighthouse')) {
    const install = spawnSync('npm', ['install', '--prefix', '/lh', '--no-fund', LIGHTHOUSE], {
      stdio: 'inherit',
    });
    if (install.status !== 0) throw new Error('npm install of Lighthouse failed');
  }
  console.log(`${LIGHTHOUSE} ${BASE_URL} runs=${String(runs)} (medians)`);
  let allFull = true;
  for (const preset of presets) {
    for (const page of pages) {
      const reports = Array.from({ length: runs }, (_, run) => measure(page, preset, run + 1));
      const scores = CATEGORIES.map((id) =>
        median(reports.map((r) => Math.round((r.categories[id]?.score ?? 0) * 100))),
      );
      allFull &&= scores.every((score) => score === 100);
      const metrics = Object.entries(METRICS).map(([label, id]) => {
        const value = median(reports.map((r) => r.audits[id]?.numericValue ?? Number.NaN));
        return `${label}=${label === 'cls' ? value.toFixed(3) : String(Math.round(value))}`;
      });
      const performance = reports.map((r) =>
        Math.round((r.categories.performance?.score ?? 0) * 100),
      );
      console.log(
        `\n== ${preset} ${page}\n   ${CATEGORIES.map((id, i) => `${id}=${String(scores[i])}`).join(' ')}` +
          `\n   ${metrics.join(' ')} (ms)  performance runs: ${performance.join(', ')}`,
      );
      const middle = reports[performance.indexOf(scores[0] ?? 0)] ?? reports[0];
      if (middle) console.log(`   open: ${openAudits(middle).join('; ')}`);
    }
  }
  console.log(`\nall categories 100: ${allFull ? 'yes' : 'no'}`);
}

function host(): void {
  const out = path.resolve(
    process.env.LIGHTHOUSE_OUT ?? path.join(os.tmpdir(), 'gannar-lighthouse'),
  );
  mkdirSync(out, { recursive: true });
  const busy = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).stdout;
  console.log(`containers running: ${busy.trim().split('\n').sort().join(', ')}`);
  spawnSync('docker', ['volume', 'create', '--label', 'gannar=1', VOLUME]);
  const result = spawnSync(
    'docker',
    [
      ...['run', '--rm', '--init', '--ipc=host', `--network=${NETWORK}`],
      ...['-v', `${VOLUME}:/lh`, '-v', `${out}:/out`],
      ...['-v', `${import.meta.dirname}:/scripts:ro`],
      ...[IMAGE, 'node', '/scripts/lighthouse.ts', '--inside'],
      ...process.argv.slice(2),
    ],
    { stdio: 'inherit' },
  );
  console.log(`reports: ${out}`);
  process.exit(result.status ?? 1);
}

if (process.argv.includes('--inside')) inside();
else host();
