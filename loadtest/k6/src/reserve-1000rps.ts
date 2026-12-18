// Mixed provider traffic at a constant arrival rate (spec 003 CA-13: 1,000 req/s for 5 minutes).
// 70% of the request rate is reserve only (a bet that is never charged), 30% is reserve + debit
// flows (two requests per iteration), so the total is LOAD_RATE requests per second.
import type { Options } from 'k6/options';
import { Counter } from 'k6/metrics';
import {
  baseThresholds,
  TREND_STATS,
  createPlayers,
  loadConfig,
  playerId,
  post,
  randomInt,
  reserveBody,
  summarize,
} from './lib.ts';

const config = loadConfig({ rate: 1000, duration: '5m', players: 2000 });
const RESERVE_ONLY_SHARE = 0.7;
const STAKES = ['1.00', '2.00', '5.00'] as const;
const EVENTS = 300;
const reserveOnlyRate = Math.round(config.rate * RESERVE_ONLY_SHARE);
const flowRate = Math.round((config.rate - reserveOnlyRate) / 2);
const expectedRequests = config.rate * config.durationSeconds;
const duration = `${String(config.durationSeconds)}s`;
const flowsAccepted = new Counter('flows_accepted');

const scenario = (rate: number, exec: string): Options['scenarios'] => ({
  [exec]: {
    executor: 'constant-arrival-rate',
    rate,
    timeUnit: '1s',
    duration,
    preAllocatedVUs: Math.max(20, Math.ceil(rate / 5)),
    maxVUs: Math.max(100, rate * 3),
    exec,
  },
});

export const options: Options = {
  scenarios: { ...scenario(reserveOnlyRate, 'reserveOnly'), ...scenario(flowRate, 'reserveDebit') },
  thresholds: {
    ...baseThresholds(),
    // The generator must keep up: dropped iterations mean the target rate was not offered.
    dropped_iterations: [`count<=${String(Math.ceil(expectedRequests * 0.001))}`],
    // The offered load itself: iterations started over the whole run.
    iterations: [
      `count>=${String(Math.floor((reserveOnlyRate + flowRate) * config.durationSeconds * 0.99))}`,
    ],
    'http_req_duration{endpoint:debit}': ['p(99)<300'],
  },
  summaryTrendStats: TREND_STATS,
};

export function setup(): void {
  createPlayers(config, config.players);
}

function bet(): {
  reserveId: string;
  body: Record<string, unknown>;
  stake: string;
  player: string;
} {
  const player = playerId(config, randomInt(config.players));
  const reserveId = `R-${config.runId}-${String(Date.now())}-${String(randomInt(1e9))}`;
  const stake = STAKES[randomInt(STAKES.length)] ?? '1.00';
  const body = reserveBody({
    reserveId,
    playerId: player,
    stake,
    eventId: `E-LT-${String(randomInt(EVENTS))}`,
  });
  return { reserveId, body, stake, player };
}

export function reserveOnly(): void {
  post(config, { path: '/v1/wallet/reserve', endpoint: 'reserve', body: bet().body });
}

export function reserveDebit(): void {
  const { reserveId, body, stake, player } = bet();
  const reserved = post(config, { path: '/v1/wallet/reserve', endpoint: 'reserve', body });
  if (reserved.body?.['decision'] !== 'ACCEPTED') return;
  flowsAccepted.add(1);
  post(config, {
    path: '/v1/wallet/debit',
    endpoint: 'debit',
    body: { reserveId, playerId: player, amount: stake },
    expected: [200, 202],
  });
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('reserve-1000rps', data);
}
