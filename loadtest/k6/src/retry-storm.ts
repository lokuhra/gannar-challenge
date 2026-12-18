// Retry storm (spec 003 CA-3): every operation is sent several times at once, exactly as a provider
// retrying after a timeout would. Exactly one copy may apply; the rest must replay the stored answer.
import type { Options } from 'k6/options';
import { Counter, Rate } from 'k6/metrics';
import {
  baseThresholds,
  TREND_STATS,
  createPlayers,
  loadConfig,
  playerId,
  post,
  postBatch,
  randomInt,
  reserveBody,
  summarize,
  type CallResult,
} from './lib.ts';

const config = loadConfig({ rate: 50, duration: '1m', players: 500 });
const COPIES = 6;
const STAKE = '2.00';
const duration = `${String(config.durationSeconds)}s`;
const consistent = new Rate('retry_consistent');
const doubleApplied = new Counter('double_applied');

export const options: Options = {
  scenarios: {
    storm: {
      executor: 'constant-arrival-rate',
      rate: config.rate,
      timeUnit: '1s',
      duration,
      preAllocatedVUs: Math.max(20, config.rate),
      maxVUs: config.rate * 10,
    },
  },
  summaryTrendStats: TREND_STATS,
  thresholds: {
    ...baseThresholds(),
    // Every group of copies agrees, and no operation was ever applied twice.
    retry_consistent: ['rate==1'],
    double_applied: ['count==0'],
  },
};

export function setup(): void {
  createPlayers(config, config.players);
}

/** True when all copies succeeded, carry the same answer, and at most one was not a replay. */
function judge(results: CallResult[], identity: string): boolean {
  const ok = results.every((r) => r.status === 200 || r.status === 202);
  const same = new Set(results.map((r) => String(r.body?.[identity]))).size === 1;
  const applied = results.filter((r) => r.body?.['idempotentReplay'] === false).length;
  if (applied > 1) doubleApplied.add(1);
  return ok && same && applied <= 1;
}

export default function (): void {
  const player = playerId(config, randomInt(config.players));
  const reserveId = `R-${config.runId}-rs-${String(__VU)}-${String(__ITER)}`;
  const body = reserveBody({
    reserveId,
    playerId: player,
    stake: STAKE,
    eventId: `E-LT-${String(randomInt(200))}`,
  });

  const reserves = postBatch(
    config,
    { path: '/v1/wallet/reserve', endpoint: 'reserve', body },
    COPIES,
  );
  consistent.add(judge(reserves, 'decisionId'));
  // Same id, different stake: a provider bug the API must refuse instead of double-booking.
  const clash = post(config, {
    path: '/v1/wallet/reserve',
    endpoint: 'reserve_conflict',
    body: { ...body, stake: '3.00', potentialPayout: '6.00' },
    expected: [409],
  });
  consistent.add(clash.status === 409);
  if (reserves[0]?.body?.['decision'] !== 'ACCEPTED') return;

  const debit = { reserveId, playerId: player, amount: STAKE };
  const debitCall = {
    path: '/v1/wallet/debit',
    endpoint: 'debit',
    body: debit,
    expected: [200, 202],
  };
  consistent.add(judge(postBatch(config, debitCall, COPIES), 'betState'));
  const settle = { reserveId, playerId: player, result: 'WON', payout: '4.00' };
  const settleCall = {
    path: '/v1/wallet/settle',
    endpoint: 'settle',
    body: settle,
    expected: [200, 202],
  };
  consistent.add(judge(postBatch(config, settleCall, COPIES), 'betState'));
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('retry-storm', data);
}
