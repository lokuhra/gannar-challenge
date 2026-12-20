// Puts the k6 seconds and the samples on one timeline and ranks what differs in the slow seconds
// (T138). It reports what moves together with a stall, not what causes it.
import type { LogEvent, Sample, Values } from './parse.ts';

export interface K6Row {
  t: number;
  requests: number;
  dropped: number;
  p50: number;
  p99: number;
  max: number;
  vus: number;
}

export interface Row extends K6Row {
  values: Values;
}

export interface Input {
  k6: readonly K6Row[];
  /** Samples by sampler name; the name prefixes its keys. */
  sources: Record<string, readonly Sample[]>;
  events: readonly LogEvent[];
  notes: readonly LogEvent[];
  options: { slowMs: number; warmupSeconds: number };
}

/** Means of one figure: in the normal seconds, just before the slow ones and in them. */
export interface Difference {
  key: string;
  normal: number;
  before: number;
  slow: number;
  /** Larger of the two differences with normal, in standard deviations of the whole run. */
  score: number;
}

export interface Episode {
  from: number;
  to: number;
}

export interface Analysis {
  rows: Row[];
  slow: Row[];
  episodes: Episode[];
  differences: Difference[];
  spread: Values;
  events: readonly LogEvent[];
  notes: readonly LogEvent[];
  received: Record<string, number>;
  slowMs: number;
}

/** Seconds before an episode that are looked at apart, as they can hold what starts it. */
const LEAD_SECONDS = 2;
/** Slow seconds this close belong to the same episode. */
const MERGE_SECONDS = 2;
/** A figure needs this many seconds with a value to be compared. */
const MIN_SECONDS = 5;

/** Every second from the first with requests (after the warm-up) to the last; missing ones are 0. */
function window(k6: readonly K6Row[], warmup: number): K6Row[] {
  const busy = k6.filter((row) => row.requests > 0).map((row) => row.t);
  if (busy.length === 0) return [];
  const byTime = new Map(k6.map((row) => [row.t, row]));
  const rows: K6Row[] = [];
  const last = Math.max(...busy);
  for (let t = Math.min(...busy) + warmup; t <= last; t += 1) {
    const empty = { t, requests: 0, dropped: 0, p50: 0, p99: 0, max: 0, vus: 0 };
    rows.push(byTime.get(t) ?? empty);
  }
  return rows;
}

function addSource(rows: ReadonlyMap<number, Row>, name: string, samples: readonly Sample[]): void {
  const full = (key: string): string =>
    key.startsWith(`${name}.`) || key.startsWith('ct.') ? key : `${name}.${key}`;
  // A figure that a source did not report in one of its samples (no such wait then) is 0.
  const keys = new Set(samples.flatMap((sample) => Object.keys(sample.values)));
  for (const sample of samples) {
    const row = rows.get(Math.floor(sample.t));
    if (row === undefined) continue;
    for (const key of keys) row.values[full(key)] = sample.values[key] ?? 0;
  }
}

/** `log.checkpoint_running`: 1 between "checkpoint starting" and "checkpoint complete". */
function addCheckpoints(rows: readonly Row[], events: readonly LogEvent[]): void {
  const marks = events.filter((event) => /checkpoint (starting|complete)/.test(event.text));
  if (marks.length === 0) return;
  for (const row of rows) {
    const last = marks.filter((mark) => Math.floor(mark.t) <= row.t).at(-1);
    row.values['log.checkpoint_running'] = last?.text.includes('starting') === true ? 1 : 0;
  }
}

function episodesOf(slow: readonly Row[]): Episode[] {
  const episodes: Episode[] = [];
  for (const row of slow) {
    const last = episodes.at(-1);
    if (last !== undefined && row.t - last.to <= MERGE_SECONDS) last.to = row.t;
    else episodes.push({ from: row.t, to: row.t });
  }
  return episodes;
}

const mean = (list: readonly number[]): number =>
  list.reduce((sum, value) => sum + value, 0) / (list.length || 1);

function deviation(list: readonly number[]): number {
  const centre = mean(list);
  return Math.sqrt(mean(list.map((value) => (value - centre) ** 2)));
}

interface Groups {
  normal: readonly Row[];
  before: readonly Row[];
  slow: readonly Row[];
}

function compare(groups: Groups, key: string, spread: number): Difference | undefined {
  const read = (rows: readonly Row[]): number[] =>
    rows.map((row) => row.values[key]).filter((value) => value !== undefined);
  const normal = read(groups.normal);
  const slow = read(groups.slow);
  if (normal.length < MIN_SECONDS || slow.length === 0 || spread === 0) return undefined;
  const base = mean(normal);
  const before = read(groups.before);
  const lead = before.length === 0 ? base : mean(before);
  const score = Math.max(Math.abs(mean(slow) - base), Math.abs(lead - base)) / spread;
  return { key, normal: base, before: lead, slow: mean(slow), score };
}

export function analyse(input: Input): Analysis {
  const { slowMs, warmupSeconds } = input.options;
  const rows: Row[] = window(input.k6, warmupSeconds).map((row) => ({ ...row, values: {} }));
  const byTime = new Map(rows.map((row) => [row.t, row]));
  for (const [name, samples] of Object.entries(input.sources)) addSource(byTime, name, samples);
  addCheckpoints(rows, input.events);
  const slow = rows.filter((row) => row.requests === 0 || row.dropped > 0 || row.p99 > slowMs);
  const episodes = episodesOf(slow);
  const isSlow = new Set(slow.map((row) => row.t));
  const before = rows.filter(
    (row) =>
      !isSlow.has(row.t) &&
      episodes.some(({ from }) => row.t < from && row.t >= from - LEAD_SECONDS),
  );
  const isBefore = new Set(before.map((row) => row.t));
  const normal = rows.filter((row) => !isSlow.has(row.t) && !isBefore.has(row.t));
  const keys = new Set(rows.flatMap((row) => Object.keys(row.values)));
  const spread: Values = {};
  for (const key of keys) {
    spread[key] = deviation(
      rows.map((row) => row.values[key]).filter((value) => value !== undefined),
    );
  }
  const differences = [...keys]
    .map((key) => compare({ normal, before, slow }, key, spread[key] ?? 0))
    .filter((difference) => difference !== undefined)
    .sort((a, b) => b.score - a.score);
  const received = Object.fromEntries(
    Object.entries(input.sources).map(([name, samples]) => [name, samples.length]),
  );
  const { events, notes } = input;
  return { rows, slow, episodes, differences, spread, events, notes, received, slowMs };
}
