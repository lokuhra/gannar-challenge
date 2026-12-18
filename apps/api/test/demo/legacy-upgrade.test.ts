import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DemoMatchResultsSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { useTestDatabase } from '../db/test-database';
import { createPlayer } from '../db/fixtures';
import {
  acceptedBet,
  answered,
  operationsServiceFor,
  settleRequest,
} from '../wallet/operations-helpers';
import { reserveServiceFor, selection } from '../wallet/reserve-helpers';

// T47c #2: what production (main 18de93a) has open when this version is deployed must settle
// exactly as 18de93a would have settled it. A bet of 18de93a is on a minted `M-` match, its
// selections carry no `selectionId`, its markets are the four of that version, and its outcomes
// came from one fixed final score drawn from the match id and the result secret.
const db = useTestDatabase();
const KEY = 'test-provider-key-0123456789abcdef';
const SECRET = 'test-result-secret-0123456789abcdef';
let app: NestFastifyApplication;

beforeAll(async () => {
  const config = loadAppConfig({
    DATABASE_URL: db.url,
    LOG_LEVEL: 'silent',
    PROVIDER_API_KEY: KEY,
    DEMO_RESULT_SECRET: SECRET,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(), {
    logger: false,
  });
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await createPlayer(db.pool, 'lg-1', 100_000n);
}, 60_000);

afterAll(async () => {
  await app.close();
});

/** The winning selection ids 18de93a decided for these ids with this secret (run from that commit). */
const OLD_WINNERS: Readonly<Record<string, readonly string[]>> = {
  'M-0123456789ab': [
    'match_winner.draw',
    'double_chance.home_or_draw',
    'double_chance.draw_or_away',
    'total_goals.under',
    'both_teams_to_score.no',
  ],
  'M-aaaaaaaaaaaa': [
    'match_winner.away',
    'double_chance.home_or_away',
    'double_chance.draw_or_away',
    'total_goals.over',
    'both_teams_to_score.yes',
  ],
};

async function results(
  playerId: string,
  reserveId: string,
  matchId: string,
): Promise<{ status: number; body: unknown }> {
  const response = await app.inject({
    method: 'POST',
    url: `/v1/demo/matches/${matchId}/results`,
    headers: { 'x-provider-key': KEY, 'content-type': 'application/json' },
    payload: JSON.stringify({ playerId, reserveId }),
  });
  return { status: response.statusCode, body: response.json() };
}

describe('an open bet of 18de93a after the upgrade', () => {
  it('is settled with the outcomes 18de93a would have decided, and the bet then settles once', async () => {
    const operations = operationsServiceFor(db.pool);
    const service = reserveServiceFor(db.pool);
    for (const [matchId, winners] of Object.entries(OLD_WINNERS)) {
      // The bet as 18de93a stored it: no selectionId, the old market names.
      const bet = await acceptedBet(service, {
        playerId: 'lg-1',
        stake: '1.00',
        selections: [selection(matchId, '2.00', { market: 'total_goals' })],
      });
      await db.pool.query('SELECT mark_legacy_demo_bets()');
      const answer = await results('lg-1', bet.reserveId, matchId);
      expect(answer.status, matchId).toBe(200);
      const decided = DemoMatchResultsSchema.parse(answer.body);
      expect(
        decided.outcomes.filter((o) => o.isWinning).map((o) => o.selectionId),
        matchId,
      ).toEqual(winners);
      const isWin = winners.includes('total_goals.over');
      const settled = answered(
        await operations.settle(
          settleRequest(bet, isWin ? 'WON' : 'LOST', isWin ? bet.potentialPayout : '0.00'),
        ),
      );
      expect(settled.betState).toBe('SETTLED');
    }
  });

  it('a bet placed after the upgrade is not legacy: it only gets its own selection', async () => {
    const service = reserveServiceFor(db.pool);
    const bet = await acceptedBet(service, {
      playerId: 'lg-1',
      stake: '1.00',
      selections: [
        selection('LM-03', '2.00', { market: 'match_winner', selectionId: 'match_winner.home' }),
      ],
    });
    const answer = await results('lg-1', bet.reserveId, 'LM-03');
    expect(answer.status).toBe(200);
    expect(DemoMatchResultsSchema.parse(answer.body).outcomes).toHaveLength(1);
  });
});
