import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest } from '../wallet/reserve-helpers';
import { postWalletRaw, startObsApp } from './obs-app';

// spec 005 CA-5: /metrics exposes the operation counters, the stage histograms, the pool gauges,
// the in-flight gauge and the active rule-set version (conventions/06).
const db = useTestDatabase();
useReconciliation(db);
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, 'met-1', 10_000n);
  app = await startObsApp(db.url);
  const accepted = reserveRequest({ playerId: 'met-1' });
  expect((await postWalletRaw(app, 'reserve', accepted)).statusCode).toBe(200);
  const rejected = reserveRequest({ playerId: 'met-1', stake: '9999.00' });
  expect(
    (await postWalletRaw(app, 'reserve', rejected)).json<{ decision: string }>().decision,
  ).toBe('REJECTED');
  await postWalletRaw(app, 'debit', {
    reserveId: accepted.reserveId,
    playerId: 'met-1',
    amount: '10.00',
  });
  await postWalletRaw(app, 'reserve', accepted); // replay
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function scrape(): Promise<{ status: number; type: string; text: string }> {
  const response = await app.inject({ method: 'GET', url: '/metrics' });
  return {
    status: response.statusCode,
    type: String(response.headers['content-type']),
    text: response.body,
  };
}

function sample(text: string, name: string, labels: Record<string, string> = {}): number | null {
  const wanted = Object.entries(labels).map(([key, value]) => `${key}="${value}"`);
  for (const line of text.split('\n')) {
    if (!line.startsWith(`${name}{`) && !line.startsWith(`${name} `)) continue;
    if (wanted.every((label) => line.includes(label)))
      return Number(line.slice(line.lastIndexOf(' ') + 1));
  }
  return null;
}

describe('spec 005 CA-5: /metrics', () => {
  it('answers in the Prometheus text format without the provider key', async () => {
    const result = await scrape();
    expect(result.status).toBe(200);
    expect(result.type).toContain('text/plain');
    expect(result.text).toContain('# TYPE gannar_operations_total counter');
  });

  it('counts operations by name and outcome', async () => {
    const { text } = await scrape();
    expect(
      sample(text, 'gannar_operations_total', { operation: 'reserve', outcome: 'ACCEPTED' }),
    ).toBe(1);
    expect(
      sample(text, 'gannar_operations_total', { operation: 'reserve', outcome: 'REJECTED' }),
    ).toBe(1);
    expect(
      sample(text, 'gannar_operations_total', { operation: 'reserve', outcome: 'REPLAY' }),
    ).toBe(1);
    expect(
      sample(text, 'gannar_operations_total', { operation: 'debit', outcome: 'APPLIED' }),
    ).toBe(1);
  });

  it('has a histogram per reserve stage', async () => {
    const { text } = await scrape();
    for (const stage of ['parse', 'risk', 'db', 'total']) {
      expect(
        sample(text, 'gannar_stage_duration_seconds_count', { operation: 'reserve', stage }),
        stage,
      ).toBe(2);
      expect(text).toContain(
        `gannar_stage_duration_seconds_bucket{le="0.005",operation="reserve",stage="${stage}"}`,
      );
    }
  });

  it('exposes pool gauges, in-flight requests and the active rule-set version', async () => {
    const { text } = await scrape();
    expect(sample(text, 'gannar_db_pool_connections', { state: 'total' })).toBeGreaterThanOrEqual(
      1,
    );
    expect(sample(text, 'gannar_db_pool_connections', { state: 'idle' })).not.toBeNull();
    expect(sample(text, 'gannar_db_pool_connections', { state: 'waiting' })).toBe(0);
    expect(sample(text, 'gannar_db_pool_max')).toBeGreaterThanOrEqual(1);
    // The scrape itself is the one request in flight.
    expect(sample(text, 'gannar_http_in_flight_requests')).toBe(1);
    expect(sample(text, 'gannar_rule_set_version')).toBeGreaterThanOrEqual(1);
    // T56a: the risk outbox backlog is visible (nothing pending or parked in an idle database).
    expect(sample(text, 'gannar_risk_outbox_pending')).toBe(0);
    expect(sample(text, 'gannar_risk_outbox_oldest_age_seconds')).toBe(0);
    expect(sample(text, 'gannar_risk_outbox_dead')).toBe(0);
  });

  it('records every HTTP request by route pattern and status class, not by raw URL', async () => {
    const { text } = await scrape();
    expect(
      sample(text, 'gannar_http_request_duration_seconds_count', {
        method: 'POST',
        route: '/v1/wallet/reserve',
        status: '200',
      }),
    ).toBe(3);
    expect(text).not.toContain('met-1');
  });
});
