import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { PROVIDER_KEY, startObsApp } from './obs-app';

// D910 (T13): per-route body limits. Provider routes keep the tight limit; the demo player
// creation accepts the contract maximum of 1,000 players.
const db = useTestDatabase();
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startObsApp(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

function post(url: string, payload: string): ReturnType<NestFastifyApplication['inject']> {
  return app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
    payload,
  });
}

/** The largest request the contract allows: 1,000 players, each with the longest escaped name. */
function maxPlayersBody(count: number): string {
  const players = Array.from({ length: count }, (_, index) => ({
    playerId: `body-${String(index).padStart(5, '0')}`,
    displayName: '"'.repeat(64), // every character escapes to two bytes in JSON
    openingBalance: '1000.00',
    currency: 'USD',
    profile: 'casual',
  }));
  return JSON.stringify({ players });
}

describe('per-route body limits', () => {
  it('POST /v1/demo/players accepts the contract maximum of 1,000 players', async () => {
    const body = maxPlayersBody(1000);
    expect(body.length).toBeGreaterThan(64 * 1024);
    const response = await post('/v1/demo/players', body);
    expect(response.statusCode).toBe(201);
    expect(response.json<unknown[]>()).toHaveLength(1000);
  }, 60_000);

  it('POST /v1/demo/players still refuses a body far above the contract maximum with 413', async () => {
    const response = await post(
      '/v1/demo/players',
      JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) }),
    );
    expect(response.statusCode).toBe(413);
    expect(ErrorSchema.parse(response.json())).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('provider routes keep the tight limit: 413 above 64 KiB', async () => {
    const response = await post(
      '/v1/wallet/reserve',
      JSON.stringify({ pad: 'x'.repeat(70 * 1024) }),
    );
    expect(response.statusCode).toBe(413);
    expect(ErrorSchema.parse(response.json())).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('the demo limit does not leak to the other routes (the tight limit is the default)', async () => {
    const response = await post('/v1/wallet/debit', 'x'.repeat(300 * 1024));
    expect(response.statusCode).toBe(413);
  });
});
