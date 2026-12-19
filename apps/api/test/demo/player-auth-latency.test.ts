import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { PROVIDER_KEY, postWallet, startApi } from '../idempotency/http-app';
import { reserveRequest, selection } from '../wallet/reserve-helpers';

// T55a L4: `authenticate` asks the API about the token (version + revoked jti) on every authenticated request,
// the bet path included. This measures what that one call costs next to the reserve it guards, in process and
// on a local database, so the number is a floor for the network hop and an upper bound for the query itself.
// It prints the figures (saved as evidence); the only assertion is a generous ceiling.
const db = useTestDatabase({ keepDemoAccounts: true });
let app: NestFastifyApplication;
const SAMPLES = 400;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);
afterAll(async () => {
  await app.close();
});

async function timed(run: () => Promise<unknown>): Promise<number[]> {
  const ms: number[] = [];
  for (let index = 0; index < 20; index += 1) await run();
  for (let index = 0; index < SAMPLES; index += 1) {
    const start = performance.now();
    await run();
    ms.push(performance.now() - start);
  }
  return ms.sort((a, b) => a - b);
}
const at = (sorted: number[], p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
const line = (name: string, sorted: number[]): string =>
  `${name}: p50 ${at(sorted, 50).toFixed(2)} ms, p95 ${at(sorted, 95).toFixed(2)} ms, p99 ${at(sorted, 99).toFixed(2)} ms (n=${String(sorted.length)})`;

describe('cost of the session check (T55a L4)', () => {
  it('the auth-state call is a small fraction of the reserve it guards', async () => {
    const check = await timed(async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/demo/players/player1/auth?jti=bench-token',
        headers: { 'x-provider-key': PROVIDER_KEY },
      });
      expect(response.statusCode).toBe(200);
    });
    let counter = 0;
    const reserve = await timed(async () => {
      counter += 1;
      const body = reserveRequest({
        playerId: 'player2',
        stake: '0.10',
        selections: [selection(`E-bench-${String(counter % 50)}`)],
      });
      await postWallet(app, 'reserve', body);
    });
    console.log(line('auth-state check', check));
    console.log(line('reserve (bet hot path)', reserve));
    console.log(
      `check p50 / reserve p50 = ${((at(check, 50) / at(reserve, 50)) * 100).toFixed(1)} %`,
    );
    expect(at(check, 95)).toBeLessThan(50);
  }, 120_000);
});
