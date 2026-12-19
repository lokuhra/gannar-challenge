import { readdirSync } from 'node:fs';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DemoMatchResultsSchema, instanceOf } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { resultsOf } from '../../src/demo/match-generator';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  acceptedBet,
  answered,
  operationsServiceFor,
  settleRequest,
} from '../wallet/operations-helpers';
import { reserveServiceFor, selection } from '../wallet/reserve-helpers';

// T67 review H1 (D146): a bet with an `LM-` leg that was open when the fixture schedule was deployed
// was priced on a 90-minute instance and must be decided on it, not on the 72 h fixture that now
// contains its creation time.
const db = useTestDatabase();
const KEY = 'test-provider-key-0123456789abcdef';
const SECRET = 'test-result-secret-0123456789abcdef';
const PLAYER = 'pf-1';
const MATCHES = ['LM-01', 'LM-02', 'LM-03', 'LM-04', 'LM-05', 'LM-06', 'LM-07', 'LM-08'];
const MARKET = 'match_winner';
const PICK = 'match_winner.home';
let app: NestFastifyApplication;

/** The instance formula of the previous version, written out: 90 minutes from a per-event offset. */
function previousInstance(eventId: string, at: Date): number {
  let sum = 0;
  for (const char of eventId) sum += char.charCodeAt(0);
  return Math.floor((at.getTime() - (sum % 90) * 60_000) / 5_400_000);
}

/** The last migration production had before the fixture schedule (T67): everything after it is undone. */
const LAST_BEFORE_UPGRADE = 1766016003100;

/** How many migration files come after `timestamp`, so a later migration does not break this test. */
function migrationsAfter(timestamp: number): number {
  return readdirSync(MIGRATIONS_DIR).filter(
    (name) => name.endsWith('.sql') && Number(name.split('_')[0]) > timestamp,
  ).length;
}

const open = new Map<string, Awaited<ReturnType<typeof acceptedBet>>>();

async function place(matchId: string): Promise<Awaited<ReturnType<typeof acceptedBet>>> {
  return acceptedBet(reserveServiceFor(db.pool), {
    playerId: PLAYER,
    stake: '1.00',
    selections: [selection(matchId, '2.00', { market: MARKET, selectionId: PICK })],
  });
}

beforeAll(async () => {
  // The database as it was before the upgrade: the bets exist when the migrations run.
  await migrate(db.url, 'down', migrationsAfter(LAST_BEFORE_UPGRADE));
  await createPlayer(db.pool, PLAYER, 100_000n);
  for (const matchId of MATCHES) open.set(matchId, await place(matchId));
  await migrate(db.url, 'up');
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
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function isWinning(reserveId: string, matchId: string): Promise<boolean | undefined> {
  const response = await app.inject({
    method: 'POST',
    url: `/v1/demo/matches/${matchId}/results`,
    headers: { 'x-provider-key': KEY, 'content-type': 'application/json' },
    payload: JSON.stringify({ playerId: PLAYER, reserveId }),
  });
  expect(response.statusCode).toBe(200);
  return DemoMatchResultsSchema.parse(response.json()).outcomes[0]?.isWinning;
}

async function createdAt(reserveId: string): Promise<Date> {
  const { rows } = await db.pool.query<{ created_at: Date }>(
    'SELECT created_at FROM bets WHERE reserve_id = $1',
    [reserveId],
  );
  return rows[0]?.created_at ?? new Date(Number.NaN);
}

const expected = (
  matchId: string,
  instance: number,
  goalModel: 'current' | 'pre-goals',
): boolean | undefined =>
  resultsOf({ matchId, secret: SECRET, instance, playerId: PLAYER }, goalModel).outcomes.find(
    (o) => o.selectionId === PICK,
  )?.isWinning;

async function closedInstance(matchId: string): Promise<number[]> {
  const { rows } = await db.pool.query<{ instance: string }>(
    'SELECT instance::text FROM closed_events WHERE player_id = $1 AND event_id = $2',
    [PLAYER, matchId],
  );
  return rows.map((row) => Number(row.instance));
}

describe('a bet with an LM- leg open at the fixture-schedule upgrade', () => {
  it('is decided on its 90-minute instance', async () => {
    const got: (boolean | undefined)[] = [];
    const want: (boolean | undefined)[] = [];
    for (const [matchId, bet] of open) {
      got.push(await isWinning(bet.reserveId, matchId));
      const instance = previousInstance(matchId, await createdAt(bet.reserveId));
      want.push(expected(matchId, instance, 'pre-goals'));
    }
    expect(got).toEqual(want);
  });

  it('closes that 90-minute instance when settled, so the new fixture stays open to the player', async () => {
    const bet = open.get('LM-01');
    if (bet === undefined) throw new Error('no bet');
    answered(await operationsServiceFor(db.pool).settle(settleRequest(bet, 'LOST')));
    expect(await closedInstance('LM-01')).toEqual([
      previousInstance('LM-01', await createdAt(bet.reserveId)),
    ]);
    expect((await place('LM-01')).reserveId).not.toBe(bet.reserveId);
  });

  it('a bet placed after the upgrade is decided and closed on its fixture', async () => {
    const bet = await place('LM-09');
    const fixture = instanceOf('LM-09', await createdAt(bet.reserveId));
    expect(await isWinning(bet.reserveId, 'LM-09')).toBe(expected('LM-09', fixture, 'current'));
    answered(await operationsServiceFor(db.pool).settle(settleRequest(bet, 'LOST')));
    expect(await closedInstance('LM-09')).toEqual([fixture]);
  });

  it('the API role cannot add to or change the mark', async () => {
    const { rows } = await db.pool.query<{ can: boolean }>(
      `SELECT has_table_privilege('gannar_app', 'prefixture_bets', 'INSERT, UPDATE, DELETE') AS can`,
    );
    expect(rows[0]?.can).toBe(false);
  });
});
