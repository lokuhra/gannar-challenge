// Settlement storm (spec 003 CA-4): LOAD_RATE settles per MINUTE (default 20,000, one minute).
// Phase 1 (prepare) reserves, and for two bets out of three debits, every bet the settle phase will
// close; the rest stay RESERVED so the settle takes the implicit-debit path. Phase 2 settles them by
// deterministic id. A tenth of the settles are repeated at once (provider retry).
import type { Options } from 'k6/options';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import {
  baseThresholds,
  TREND_STATS,
  createPlayers,
  loadConfig,
  playerId,
  post,
  reserveBody,
  summarize,
} from './lib.ts';
import { settlePlan } from './settle-plan.ts';

const config = loadConfig({ rate: 20_000, duration: '1m', players: 2000 });
const STAKE = '1.00';
const PAYOUT = '2.00';
const PREPARE_RATE = 500;
// Prepare covers one settle more than the rate promises: k6 can fire an extra arrival (T16a).
const plan = settlePlan(config.rate, config.durationSeconds, PREPARE_RATE);
const total = plan.expectedSettles;
const prepareSeconds = plan.prepareSeconds;
const prepareRejected = new Counter('prepare_rejected');

export const options: Options = {
  scenarios: {
    prepare: {
      executor: 'constant-arrival-rate',
      rate: PREPARE_RATE,
      timeUnit: '1s',
      duration: `${String(prepareSeconds)}s`,
      preAllocatedVUs: 100,
      maxVUs: 1500,
      exec: 'prepare',
    },
    settle: {
      executor: 'constant-arrival-rate',
      rate: config.rate,
      timeUnit: '1m',
      duration: `${String(config.durationSeconds)}s`,
      startTime: `${String(prepareSeconds + 10)}s`,
      preAllocatedVUs: 100,
      maxVUs: 2000,
      exec: 'settle',
    },
  },
  summaryTrendStats: TREND_STATS,
  thresholds: {
    ...baseThresholds(),
    'http_req_duration{endpoint:settle}': ['p(99)<300'],
    // A rejected preparation bet means the suite parameters, not the API, are wrong.
    prepare_rejected: ['count==0'],
    'dropped_iterations{scenario:settle}': [`count<=${String(Math.ceil(total * 0.001))}`],
    'http_reqs{endpoint:settle}': [`count>=${String(Math.floor(total * 0.99))}`],
  },
};

export function setup(): void {
  createPlayers(config, config.players);
}

const idOf = (index: number): string => `R-${config.runId}-st-${String(index)}`;
const playerOf = (index: number): string => playerId(config, index % config.players);

export function prepare(): void {
  const index = exec.scenario.iterationInTest;
  const body = reserveBody({
    reserveId: idOf(index),
    playerId: playerOf(index),
    stake: STAKE,
    eventId: `E-LT-${String(index % 200)}`,
  });
  const reserved = post(config, { path: '/v1/wallet/reserve', endpoint: 'reserve', body });
  if (reserved.body?.['decision'] !== 'ACCEPTED') {
    prepareRejected.add(1);
    return;
  }
  if (index % 3 !== 0) {
    post(config, {
      path: '/v1/wallet/debit',
      endpoint: 'debit',
      body: { reserveId: idOf(index), playerId: playerOf(index), amount: STAKE },
      expected: [200, 202],
    });
  }
}

export function settle(): void {
  const index = exec.scenario.iterationInTest;
  const won = index % 2 === 0;
  const body = {
    reserveId: idOf(index),
    playerId: playerOf(index),
    result: won ? 'WON' : 'LOST',
    payout: won ? PAYOUT : '0.00',
  };
  post(config, { path: '/v1/wallet/settle', endpoint: 'settle', body });
  if (index % 10 === 0)
    post(config, { path: '/v1/wallet/settle', endpoint: 'settle_replay', body });
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('settle-storm', data);
}
