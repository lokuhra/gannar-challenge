// The text report of stalls.ts (T138).
import type { Analysis, Episode, Row } from './correlate.ts';

const TOP_DIFFERENCES = 30;
const TOP_PER_SECOND = 6;
const MAX_SLOW_SECONDS = 60;
/** Deviations from normal below this are not listed under a slow second. */
const NOTABLE = 1.5;

const format = (value: number): string =>
  Math.abs(value) >= 100 || Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2);

const cells = (values: readonly (string | number)[]): string =>
  values.map((value) => String(value).padStart(8)).join(' ');

/** Sum of the figures whose key matches; `-` when the sampler gave nothing that second. */
function total(row: Row, pattern: RegExp): string {
  const found = Object.entries(row.values).filter(([key]) => pattern.test(key));
  return found.length === 0 ? '-' : format(found.reduce((sum, [, value]) => sum + value, 0));
}

function timeline(analysis: Analysis, zero: number): string[] {
  const header = ['second', 'requests', 'dropped', 'p99_ms', 'max_ms', 'pool_wait'];
  return [
    cells([...header, 'lockwait', 'cpu_psi%', 'io_psi%']),
    ...analysis.rows.map((row) =>
      cells([
        row.t - zero,
        row.requests,
        row.dropped,
        row.p99.toFixed(0),
        row.max.toFixed(0),
        total(row, /\.pool\.waiting$/),
        total(row, /^pg\.lockwait\.total$/),
        total(row, /^vm\.psi\.cpu\.some$/),
        total(row, /^vm\.psi\.io\.some$/),
      ]),
    ),
  ];
}

function slowSecond(analysis: Analysis, row: Row, zero: number): string {
  const normal = new Map(analysis.differences.map((d) => [d.key, d.normal]));
  const notable = Object.entries(row.values)
    .map(([key, value]) => {
      const spread = analysis.spread[key] ?? 0;
      const base = normal.get(key);
      const score = base === undefined || spread === 0 ? 0 : Math.abs(value - base) / spread;
      return { key, value, base: base ?? 0, score };
    })
    .filter((item) => item.score >= NOTABLE)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_PER_SECOND)
    .map((item) => `${item.key}=${format(item.value)} (normal ${format(item.base)})`);
  const head = `second ${String(row.t - zero)}: p99 ${row.p99.toFixed(0)} ms, ${String(row.requests)} requests, ${String(row.dropped)} dropped`;
  return `${head}\n    ${notable.join('; ') || 'nothing sampled stands out'}`;
}

function episode(analysis: Analysis, { from, to }: Episode, zero: number): string[] {
  const near = (t: number): boolean => t >= from - 2 && t < to + 1;
  const events = analysis.events.filter((event) => near(event.t));
  const notes = analysis.notes.filter((note) => near(note.t));
  return [
    `episode: seconds ${String(from - zero)}-${String(to - zero)}`,
    ...events.map((event) => `  log     ${(event.t - zero).toFixed(1)}: ${event.text}`),
    ...notes.map((note) => `  blocker ${(note.t - zero).toFixed(1)}: ${note.text}`),
  ];
}

export function renderReport(analysis: Analysis): string {
  const zero = analysis.rows[0]?.t ?? 0;
  const received = Object.entries(analysis.received)
    .map(([name, count]) => `${name} ${String(count)}`)
    .join(', ');
  const head = [
    `Second 0 is unix time ${String(zero)}. Samples received: ${received || 'none'}`,
    `Slow seconds: ${String(analysis.slow.length)} of ${String(analysis.rows.length)} (p99 over ${String(analysis.slowMs)} ms, dropped iterations or no requests)`,
    '',
    ...timeline(analysis, zero),
    '',
    `Server log events: ${String(analysis.events.length)}`,
    ...analysis.events.map((event) => `  ${(event.t - zero).toFixed(1)}: ${event.text}`),
    '',
  ];
  if (analysis.slow.length === 0)
    return [...head, 'No slow second: nothing to compare.'].join('\n');
  return [
    ...head,
    'Slow seconds',
    ...analysis.slow.slice(0, MAX_SLOW_SECONDS).map((row) => slowSecond(analysis, row, zero)),
    '',
    ...analysis.episodes.flatMap((item) => episode(analysis, item, zero)),
    '',
    'What differs (means; "before" is the 2 s ahead of each episode; score in standard deviations).',
    'Moving together is not causing: a figure that already differs "before" is the better suspect.',
    `${'figure'.padEnd(48)} ${cells(['normal', 'before', 'slow', 'score'])}`,
    ...analysis.differences
      .slice(0, TOP_DIFFERENCES)
      .map(
        (d) =>
          `${d.key.padEnd(48)} ${cells([format(d.normal), format(d.before), format(d.slow), d.score.toFixed(1)])}`,
      ),
  ].join('\n');
}
