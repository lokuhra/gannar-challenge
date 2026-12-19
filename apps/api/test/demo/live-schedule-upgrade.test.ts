import { readdirSync } from 'node:fs';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DemoMatchResultsSchema, instanceOf, type SettleRequest } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { preliveInstanceOf } from '../../src/demo/legacy-results';
import { resultsOf } from '../../src/demo/match-generator';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  acceptedBet,
  answered,
  cancelRequest,
  debitRequest,
  operationsServiceFor,
  settleRequest,
} from '../wallet/operations-helpers';
import { reserveServiceFor, selection } from '../wallet/reserve-helpers';

// T107/T108 (D161): a bet open when the 12-hour schedule and the higher goal rates are deployed is
// decided on the instance and the model it was priced on, and closes that instance.
const db = useTestDatabase();
const KEY = 'test-provider-key-0123456789abcdef';
const SECRET = 'test-result-secret-0123456789abcdef';
const PLAYER = 'ls-1';
const MATCHES = ['LM-01', 'LM-05', 'LM-42', 'LM-99', 'LM-100', 'LM-144', 'M-0123456789ab'];
const MARKET = 'total_goals_2_5';
const PICK = `${MARKET}.over`;
/** The last migration production had before this change. */
const LAST_BEFORE_UPGRADE = 1766016004200;
let app: NestFastifyApplication;

/** The formula of the fixture schedule of T67, written out: 3 days, a kickoff every 30 minutes. */
function previousInstance(eventId: string, at: Date): number {
  if (eventId.startsWith('LM-')) {
    const slot = Number(eventId.slice(3)) - 1;
    return Math.floor(
      (at.getTime() - (1_767_571_200_000 + slot * 1_800_000) + 129_600_000) / 259_200_000,
    );
  }
  let sum = 0;
  for (const char of eventId) sum += char.charCodeAt(0);
  return Math.floor((at.getTime() - (sum % 90) * 60_000) / 5_400_000);
}

const migrationsAfter = (timestamp: number): number =>
  readdirSync(MIGRATIONS_DIR).filter(
    (name) => name.endsWith('.sql') && Number(name.split('_')[0]) > timestamp,
  ).length;

type Bet = Awaited<ReturnType<typeof acceptedBet>>;
const open = new Map<string, Bet>();
/** A second player whose bets were already finished when the upgrade ran (T109). */
const SETTLED_PLAYER = 'ls-2';
const settled = new Map<string, { bet: Bet; request: SettleRequest }>();
let cancelled: Bet;

async function place(matchId: string, playerId = PLAYER): Promise<Bet> {
  return acceptedBet(reserveServiceFor(db.pool), {
    playerId,
    stake: '1.00',
    selections: [selection(matchId, '2.00', { market: MARKET, selectionId: PICK })],
  });
}

/** Settles a bet before the upgrade with the result the previous schedule and model gave. */
async function settleBeforeUpgrade(matchId: string): Promise<void> {
  const bet = await place(matchId, SETTLED_PLAYER);
  const operations = operationsServiceFor(db.pool);
  answered(await operations.debit(debitRequest(bet, '1.00')));
  const instance = previousInstance(matchId, await createdAt(bet.reserveId));
  const won = pick(matchId, instance, 'pre-goals', SETTLED_PLAYER) === true;
  const request = settleRequest(bet, won ? 'WON' : 'LOST', won ? '2.00' : '0.00');
  answered(await operations.settle(request));
  settled.set(matchId, { bet, request });
}

beforeAll(async () => {
  await migrate(db.url, 'down', migrationsAfter(LAST_BEFORE_UPGRADE));
  await createPlayer(db.pool, PLAYER, 100_000n);
  await createPlayer(db.pool, SETTLED_PLAYER, 100_000n);
  for (const matchId of MATCHES) open.set(matchId, await place(matchId));
  for (const matchId of MATCHES) await settleBeforeUpgrade(matchId);
  cancelled = await place('LM-07', SETTLED_PLAYER);
  answered(await operationsServiceFor(db.pool).cancel(cancelRequest(cancelled)));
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

type Answer = { statusCode: number; json(): unknown };

const post = (url: string, payload: object): Promise<Answer> =>
  app.inject({
    method: 'POST',
    url,
    headers: { 'x-provider-key': KEY, 'content-type': 'application/json' },
    payload: JSON.stringify(payload),
  });

async function isWinning(
  reserveId: string,
  matchId: string,
  playerId = PLAYER,
): Promise<boolean | undefined> {
  const response = await post(`/v1/demo/matches/${matchId}/results`, { playerId, reserveId });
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

async function closedInstance(matchId: string): Promise<number[]> {
  const { rows } = await db.pool.query<{ instance: string }>(
    'SELECT instance::text FROM closed_events WHERE player_id = $1 AND event_id = $2',
    [PLAYER, matchId],
  );
  return rows.map((row) => Number(row.instance));
}

const pick = (
  matchId: string,
  instance: number,
  goalModel: 'current' | 'pre-goals',
  playerId = PLAYER,
): boolean | undefined =>
  resultsOf({ matchId, secret: SECRET, instance, playerId }, goalModel).outcomes.find(
    (o) => o.selectionId === PICK,
  )?.isWinning;

/** Balances, ledger and closings of the second player: a retry must not change any of them. */
async function moneyOfSettled(): Promise<unknown> {
  const { rows } = await db.pool.query(
    `SELECT (SELECT row_to_json(w) FROM (SELECT balance, held, exposure FROM wallets
                                          WHERE player_id = $1) w) AS wallet,
            (SELECT count(*)::int FROM ledger WHERE player_id = $1) AS ledger,
            (SELECT count(*)::int FROM closed_events WHERE player_id = $1) AS closed`,
    [SETTLED_PLAYER],
  );
  return rows[0];
}

describe('a bet finished before the live-schedule upgrade (T109)', () => {
  it('a results call gives the outcome it was settled with', async () => {
    const got: (boolean | undefined)[] = [];
    for (const [matchId, { bet }] of settled) {
      got.push(await isWinning(bet.reserveId, matchId, SETTLED_PLAYER));
    }
    expect(got).toEqual([...settled.values()].map(({ request }) => request.result === 'WON'));
  });

  it('a multi-ticket settle retry answers 200 on every ticket and moves nothing', async () => {
    const before = await moneyOfSettled();
    const statuses: number[] = [];
    // As the player front does: results of the ticket, then settle with what they say.
    for (const [matchId, { bet }] of settled) {
      const won = (await isWinning(bet.reserveId, matchId, SETTLED_PLAYER)) === true;
      const request = settleRequest(bet, won ? 'WON' : 'LOST', won ? '2.00' : '0.00');
      statuses.push((await post('/v1/wallet/settle', request)).statusCode);
    }
    expect(statuses).toEqual(MATCHES.map(() => 200));
    expect(await moneyOfSettled()).toEqual(before);
  });

  it('every bet with a demo leg is marked, whatever its state', async () => {
    const { rows } = await db.pool.query<{ reserve_id: string }>(
      'SELECT reserve_id FROM prelive_bets',
    );
    const marked = new Set(rows.map((row) => row.reserve_id));
    const expected = [
      ...[...open.values()],
      ...[...settled.values()].map(({ bet }) => bet),
      cancelled,
    ];
    expect(expected.filter((bet) => !marked.has(bet.reserveId))).toEqual([]);
  });
});

describe('a bet open at the live-schedule upgrade', () => {
  it('is decided on the instance and the goal model it was priced on', async () => {
    const got: (boolean | undefined)[] = [];
    const want: (boolean | undefined)[] = [];
    for (const [matchId, bet] of open) {
      const instance = previousInstance(matchId, await createdAt(bet.reserveId));
      got.push(await isWinning(bet.reserveId, matchId));
      want.push(pick(matchId, instance, 'pre-goals'));
    }
    expect(got).toEqual(want);
  });

  it('closes that previous instance when settled, and the new fixture stays open', async () => {
    const bet = open.get('LM-05');
    if (bet === undefined) throw new Error('no bet');
    answered(await operationsServiceFor(db.pool).settle(settleRequest(bet, 'LOST')));
    expect(await closedInstance('LM-05')).toEqual([
      previousInstance('LM-05', await createdAt(bet.reserveId)),
    ]);
    expect((await place('LM-05')).reserveId).not.toBe(bet.reserveId);
  });

  it('a bet placed after the upgrade, on a new slot, is decided and closed on its fixture', async () => {
    const bet = await place('LM-240');
    const fixture = instanceOf('LM-240', await createdAt(bet.reserveId));
    expect(await isWinning(bet.reserveId, 'LM-240')).toBe(pick('LM-240', fixture, 'current'));
    answered(await operationsServiceFor(db.pool).settle(settleRequest(bet, 'LOST')));
    expect(await closedInstance('LM-240')).toEqual([fixture]);
  });

  it('the previous formula in SQL and TypeScript agree, at the boundaries too', async () => {
    const edge = 1_767_571_200_000 + 116 * 259_200_000 + 129_600_000;
    for (const id of ['LM-01', 'LM-99', 'LM-144', 'M-0123456789ab']) {
      const slot = id.startsWith('LM-') ? Number(id.slice(3)) - 1 : 0;
      for (const ms of [-1, 0, 1, 86_400_000]) {
        const at = new Date(edge + slot * 1_800_000 + ms);
        const { rows } = await db.pool.query<{ n: string }>(
          'SELECT prelive_event_instance($1, $2::timestamptz)::text AS n',
          [id, at.toISOString()],
        );
        expect(Number(rows[0]?.n), `${id} ${String(ms)}`).toBe(previousInstance(id, at));
        expect(preliveInstanceOf(id, at)).toBe(previousInstance(id, at));
      }
    }
  });

  it('the API role cannot add to or change the mark', async () => {
    const { rows } = await db.pool.query<{ can: boolean }>(
      `SELECT has_table_privilege('gannar_app', 'prelive_bets', 'INSERT, UPDATE, DELETE') AS can`,
    );
    expect(rows[0]?.can).toBe(false);
  });
});
