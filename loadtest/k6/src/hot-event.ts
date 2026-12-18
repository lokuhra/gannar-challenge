// Hot-event liability (T54): every reserve of every player is on ONE event, so each decision has to
// charge the same event liability counter. Run it once with eventLiabilityShards = 1 and once with 8
// and compare the reserve latency: that is the experiment behind D139.
import type { Options } from 'k6/options';
import { baseThresholds, TREND_STATS, createPlayers, loadConfig, playerId, post } from './lib.ts';
import { randomInt, reserveBody, summarize } from './lib.ts';

const config = loadConfig({ rate: 1000, duration: '1m', players: 2000 });
const expectedRequests = config.rate * config.durationSeconds;
const STAKES = ['1.00', '2.00', '5.00'] as const;

export const options: Options = {
  scenarios: {
    hot: {
      executor: 'constant-arrival-rate',
      rate: config.rate,
      timeUnit: '1s',
      duration: `${String(config.durationSeconds)}s`,
      preAllocatedVUs: Math.max(20, Math.ceil(config.rate / 5)),
      maxVUs: Math.max(100, config.rate * 3),
    },
  },
  thresholds: {
    ...baseThresholds(),
    dropped_iterations: [`count<=${String(Math.ceil(expectedRequests * 0.001))}`],
  },
  summaryTrendStats: TREND_STATS,
};

export function setup(): void {
  createPlayers(config, config.players);
}

export default function (): void {
  const body = reserveBody({
    reserveId: `R-${config.runId}-${String(Date.now())}-${String(randomInt(1e9))}`,
    playerId: playerId(config, randomInt(config.players)),
    stake: STAKES[randomInt(STAKES.length)] ?? '1.00',
    eventId: 'E-LT-hot',
  });
  post(config, { path: '/v1/wallet/reserve', endpoint: 'reserve', body });
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('hot-event', data);
}
