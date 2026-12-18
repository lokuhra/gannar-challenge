// Many concurrent reserves of ONE player (spec 003 CA-2 under k6). The wallet holds 100.00 and each
// stake is 10.00, so at most 10 bets can ever be accepted and the balance must never go negative.
import type { Options } from 'k6/options';
import { Counter } from 'k6/metrics';
import { createPlayers, get, loadConfig, playerId, post, reserveBody, summarize } from './lib.ts';
import { baseThresholds, TREND_STATS } from './lib.ts';
import { check } from 'k6';

const config = loadConfig({ rate: 400, duration: '10s', players: 1 });
const OPENING = '100.00';
const STAKE = '10.00';
const MAX_ACCEPTED = 10;
const BURST = config.rate;
const accepted = new Counter('bets_accepted');
const overdrafts = new Counter('overdrafts_seen');

export const options: Options = {
  scenarios: {
    burst: {
      executor: 'shared-iterations',
      vus: Math.min(50, BURST),
      iterations: BURST,
      maxDuration: '2m',
    },
  },
  summaryTrendStats: TREND_STATS,
  thresholds: {
    ...baseThresholds(),
    // One wallet is a serial queue by design (row lock): 50 concurrent requests on it wait for each
    // other, so this is a bounded-wait check, not the 300 ms SLO of the mixed traffic (D910).
    'http_req_duration{endpoint:reserve}': ['p(99)<2000'],
    // The money guarantee: never more accepted stakes than the balance can hold.
    bets_accepted: [`count<=${String(MAX_ACCEPTED)}`],
    overdrafts_seen: ['count==0'],
  },
};

export function setup(): void {
  createPlayers(config, 1, OPENING);
}

function available(body: Record<string, unknown> | null): string | undefined {
  const balance = body?.['balance'] as Record<string, unknown> | undefined;
  return typeof balance?.['available'] === 'string' ? balance['available'] : undefined;
}

export default function (): void {
  const reserveId = `R-${config.runId}-burst-${String(__VU)}-${String(__ITER)}`;
  const body = reserveBody({
    reserveId,
    playerId: playerId(config, 0),
    stake: STAKE,
    eventId: 'E-LT-burst',
  });
  const result = post(config, { path: '/v1/wallet/reserve', endpoint: 'reserve', body });
  if (result.body?.['decision'] === 'ACCEPTED') accepted.add(1);
  if (available(result.body)?.startsWith('-')) overdrafts.add(1);
}

export function teardown(): void {
  const wallet = get(config, `/v1/demo/players/${playerId(config, 0)}/wallet`, 'wallet');
  check(wallet, {
    'wallet readable': (r) => r.status === 200,
    'balance unchanged by holds': (r) => r.body?.['total'] === OPENING,
    'available never negative': (r) => !String(r.body?.['available']).startsWith('-'),
  });
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('same-player-burst', data);
}
