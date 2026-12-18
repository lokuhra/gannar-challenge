// Shared helpers of the k6 scenarios. k6 runs this file as TypeScript; imports carry the .ts extension.
import http from 'k6/http';
import { Counter } from 'k6/metrics';

declare const __ENV: Record<string, string | undefined>;

export interface LoadConfig {
  baseUrl: string;
  providerKey: string;
  /** Unique per run: keeps ids and players of two runs apart. */
  runId: string;
  /** Requests (or settles) per time unit; the unit depends on the scenario. */
  rate: number;
  durationSeconds: number;
  players: number;
  openingBalance: string;
}

const SECONDS = { s: 1, m: 60, h: 3600 } as const;
// The API body limit is below the contract maximum of 1,000, so create in smaller calls.
const MAX_PLAYERS_PER_CALL = 100;

/** "30s", "5m", "1h" to seconds. */
export function parseDuration(text: string): number {
  const match = /^(\d+)(s|m|h)$/.exec(text);
  if (!match) throw new Error(`invalid duration "${text}" (use 30s, 5m, 1h)`);
  return Number(match[1]) * SECONDS[match[2] as keyof typeof SECONDS];
}

function required(name: string): string {
  const value = __ENV[name];
  if (value === undefined || value === '') throw new Error(`${name} is required`);
  return value;
}

export function loadConfig(defaults: {
  rate: number;
  duration: string;
  players: number;
}): LoadConfig {
  return {
    baseUrl: required('API_URL'),
    providerKey: required('PROVIDER_KEY'),
    runId: required('RUN_ID'),
    rate: Number(__ENV['LOAD_RATE'] ?? defaults.rate),
    durationSeconds: parseDuration(__ENV['LOAD_DURATION'] ?? defaults.duration),
    players: Number(__ENV['LOAD_PLAYERS'] ?? defaults.players),
    openingBalance: __ENV['LOAD_OPENING_BALANCE'] ?? '1000000.00',
  };
}

/** 5xx and network failures: the guarantee is zero of them (counter threshold `count==0`). */
export const serverErrors = new Counter('server_errors');

export interface CallResult {
  status: number;
  body: Record<string, unknown> | null;
}

function parse(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function paramsFor(
  config: LoadConfig,
  endpoint: string,
  expected: number[],
): http.RefinedParams<'text'> {
  return {
    headers: { 'content-type': 'application/json', 'x-provider-key': config.providerKey },
    tags: { endpoint },
    responseCallback: http.expectedStatuses(...expected),
  };
}

function noteServerError(response: { status: number }): void {
  if (response.status === 0 || response.status >= 500) serverErrors.add(1);
}

export interface Call {
  path: string;
  /** Tags the request so thresholds can target it. */
  endpoint: string;
  body: unknown;
  /** Statuses that are not failures for this request (default 200). */
  expected?: number[];
}

function toResult(response: { status: number; body: unknown }): CallResult {
  noteServerError(response);
  return { status: response.status, body: parse(response.body as string | null) };
}

/** POST a JSON body. */
export function post(config: LoadConfig, call: Call): CallResult {
  const params = paramsFor(config, call.endpoint, call.expected ?? [200]);
  return toResult(http.post(`${config.baseUrl}${call.path}`, JSON.stringify(call.body), params));
}

/** Several identical POSTs at once (a retry storm). */
export function postBatch(config: LoadConfig, call: Call, copies: number): CallResult[] {
  const payload = JSON.stringify(call.body);
  const requests = Array.from({ length: copies }, () => ({
    method: 'POST' as const,
    url: `${config.baseUrl}${call.path}`,
    body: payload,
    params: paramsFor(config, call.endpoint, call.expected ?? [200]),
  }));
  return http.batch(requests).map(toResult);
}

export function get(config: LoadConfig, path: string, endpoint: string): CallResult {
  const response = http.get(`${config.baseUrl}${path}`, paramsFor(config, endpoint, [200]));
  noteServerError(response);
  return toResult(response);
}

export function playerId(config: LoadConfig, index: number): string {
  return `LT-${config.runId}-${String(index)}`;
}

/** Creates the run's players (idempotent endpoint) in calls of at most 1,000. */
export function createPlayers(
  config: LoadConfig,
  count: number,
  openingBalance = config.openingBalance,
): void {
  for (let from = 0; from < count; from += MAX_PLAYERS_PER_CALL) {
    const size = Math.min(MAX_PLAYERS_PER_CALL, count - from);
    const players = Array.from({ length: size }, (_, offset) => ({
      playerId: playerId(config, from + offset),
      displayName: `Load ${String(from + offset)}`,
      openingBalance,
      currency: 'USD',
    }));
    const result = post(config, {
      path: '/v1/demo/players',
      endpoint: 'setup',
      body: { players },
      expected: [201],
    });
    if (result.status !== 201) throw new Error(`player setup failed with ${String(result.status)}`);
  }
}

export interface ReserveShape {
  reserveId: string;
  playerId: string;
  stake: string;
  eventId: string;
}

/** A single-selection bet at odds 2.00: the payout is twice the stake, so PAYOUT_MISMATCH never fires. */
export function reserveBody(shape: ReserveShape): Record<string, unknown> {
  const [whole = '0'] = shape.stake.split('.');
  return {
    reserveId: shape.reserveId,
    playerId: shape.playerId,
    currency: 'USD',
    stake: shape.stake,
    potentialPayout: `${String(Number(whole) * 2)}.00`,
    selections: [{ eventId: shape.eventId, market: 'Match winner', odds: '2.00', isLive: false }],
  };
}

/** Percentiles saved in every summary; k6 only computes p(99) when asked. */
export const TREND_STATS = ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'];

/** The threshold set every scenario shares: no 5xx, no unexpected status, reserve p99 under the SLO. */
export function baseThresholds(): Record<string, string[]> {
  return {
    server_errors: ['count==0'],
    http_req_failed: ['rate==0'],
    'http_req_duration{endpoint:reserve}': ['p(99)<300'],
  };
}

export function pick<T>(items: readonly T[], seed: number): T {
  return items[seed % items.length] as T;
}

export function randomInt(below: number): number {
  return Math.floor(Math.random() * below);
}

interface SummaryMetric {
  values: Record<string, number>;
  thresholds?: Record<string, { ok: boolean }>;
}
interface SummaryData {
  metrics: Record<string, SummaryMetric>;
}

/** End-of-test output: the JSON that run.ts turns into evidence, and the thresholds on stdout. */
export function summarize(scenario: string, data: SummaryData): Record<string, string> {
  const lines = [`k6 summary: ${scenario}`];
  for (const [name, metric] of Object.entries(data.metrics)) {
    for (const [expression, result] of Object.entries(metric.thresholds ?? {})) {
      lines.push(`  ${result.ok ? 'PASS' : 'FAIL'}  ${name}  ${expression}`);
    }
  }
  const requests = data.metrics['http_reqs']?.values;
  if (requests)
    lines.push(`  http_reqs: ${String(requests['count'])} (${String(requests['rate'])}/s)`);
  return {
    stdout: `${lines.join('\n')}\n`,
    [`/out/${__ENV['EVIDENCE_PREFIX'] ?? 'k6'}-summary.json`]: JSON.stringify(data, null, 2),
  };
}
