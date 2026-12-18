import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  cancelRequest,
  debitRequest,
  expectReconciled,
  ledgerKinds,
  settleRequest,
  snapshot,
  type BetKey,
} from '../wallet/operations-helpers';
import { reserveRequest } from '../wallet/reserve-helpers';
import { postWallet, startApi, withoutReplayFlag, type HttpAnswer } from './http-app';

// spec 003 CA-4: debit, settle and cancel replays move money once: concurrent duplicates, replays
// after the response and replays after the service restarted (a new Nest app with a new pool on the
// same database) all answer the stored response with idempotentReplay: true.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const STORM = 20;
let app: NestFastifyApplication;
let playerSequence = 0;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

type Path = 'reserve' | 'debit' | 'settle' | 'cancel';

interface Step {
  readonly path: Exclude<Path, 'reserve'>;
  readonly body: unknown;
}

interface Scenario {
  readonly name: string;
  readonly steps: (bet: BetKey) => readonly Step[];
  readonly ledger: readonly string[];
  readonly total: string;
}

const SCENARIOS: readonly Scenario[] = [
  {
    name: 'debit',
    steps: (bet) => [{ path: 'debit', body: debitRequest(bet) }],
    ledger: ['HOLD', 'DEBIT'],
    total: '90.00',
  },
  {
    name: 'debit then settle WON',
    steps: (bet) => [
      { path: 'debit', body: debitRequest(bet) },
      { path: 'settle', body: settleRequest(bet, 'WON', '20.00') },
    ],
    ledger: ['HOLD', 'DEBIT', 'PAYOUT'],
    total: '110.00',
  },
  {
    name: 'settle WON before debit, then the late debit (ALREADY_APPLIED)',
    steps: (bet) => [
      { path: 'settle', body: settleRequest(bet, 'WON', '20.00') },
      { path: 'debit', body: debitRequest(bet) },
    ],
    ledger: ['HOLD', 'DEBIT', 'PAYOUT'],
    total: '110.00',
  },
  {
    name: 'cancel before debit',
    steps: (bet) => [{ path: 'cancel', body: cancelRequest(bet, 'event abandoned') }],
    ledger: ['HOLD', 'RELEASE'],
    total: '100.00',
  },
  {
    name: 'debit then cancel (refund)',
    steps: (bet) => [
      { path: 'debit', body: debitRequest(bet) },
      { path: 'cancel', body: cancelRequest(bet) },
    ],
    ledger: ['HOLD', 'DEBIT', 'REFUND'],
    total: '100.00',
  },
  {
    name: 'debit then settle VOID',
    steps: (bet) => [
      { path: 'debit', body: debitRequest(bet) },
      { path: 'settle', body: settleRequest(bet, 'VOID') },
    ],
    ledger: ['HOLD', 'DEBIT', 'REFUND'],
    total: '100.00',
  },
];

/** A new player with 100.00 and one accepted bet of 10.00 at 2.00 (potential payout 20.00). */
async function newBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `ops-replay-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  const request = reserveRequest({ playerId });
  const answer = await postWallet(app, 'reserve', request);
  expect(answer.body).toMatchObject({ decision: 'ACCEPTED' });
  return request;
}

function sendStorm(step: Step): Promise<HttpAnswer[]> {
  return Promise.all(Array.from({ length: STORM }, () => postWallet(app, step.path, step.body)));
}

/** Exactly one fresh answer; the others are the same stored response flagged as a replay. */
function expectOneApplied(answers: readonly HttpAnswer[]): HttpAnswer {
  const fresh = answers.filter((answer) => answer.body.idempotentReplay === false);
  expect(fresh).toHaveLength(1);
  const original = fresh[0] as HttpAnswer;
  expect(original.status).toBe(200);
  for (const answer of answers) {
    expect(answer.status).toBe(200);
    expect(withoutReplayFlag(answer.body)).toEqual(withoutReplayFlag(original.body));
  }
  return original;
}

async function restartApi(): Promise<void> {
  await app.close();
  app = await startApi(db.url);
}

describe('CA-4: operation replays move money once', () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.name}: concurrent duplicates, later replays and replays after restart`, async () => {
      const bet = await newBet();
      const steps = scenario.steps(bet);
      const originals: HttpAnswer[] = [];
      for (const step of steps) {
        originals.push(expectOneApplied(await sendStorm(step)));
      }
      const applied = await snapshot(db.pool, bet);

      await restartApi();
      const replays: HttpAnswer[] = [];
      for (const step of steps) {
        replays.push(await postWallet(app, step.path, step.body));
      }

      replays.forEach((replay, index) => {
        const original = originals[index] as HttpAnswer;
        expect(replay.status).toBe(original.status);
        expect(replay.body.idempotentReplay).toBe(true);
        expect(withoutReplayFlag(replay.body)).toEqual(withoutReplayFlag(original.body));
      });
      expect(await snapshot(db.pool, bet)).toEqual(applied);
      expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(scenario.ledger);
      expect(originals.at(-1)?.body.balance).toMatchObject({ total: scenario.total });
      await expectReconciled(db.pool, bet.playerId);
    });
  }

  it('a parked settle replays its stored 202 before and after the reserve, applied once', async () => {
    playerSequence += 1;
    const playerId = `ops-replay-${String(playerSequence)}`;
    await createPlayer(db.pool, playerId, 10_000n);
    const reserve = reserveRequest({ playerId });
    const settle = settleRequest(reserve, 'WON', '20.00');

    const parkedAnswers = await Promise.all(
      Array.from({ length: STORM }, () => postWallet(app, 'settle', settle)),
    );
    for (const answer of parkedAnswers) {
      expect(answer.status).toBe(202);
      expect(withoutReplayFlag(answer.body)).toEqual(parkedAnswers[0]?.body);
    }
    await restartApi();
    expect(await postWallet(app, 'reserve', reserve)).toMatchObject({
      body: { decision: 'ACCEPTED' },
    });
    const replayAfterApply = await postWallet(app, 'settle', settle);

    expect(replayAfterApply).toEqual(parkedAnswers[0]);
    expect(await ledgerKinds(db.pool, reserve.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    await expectReconciled(db.pool, playerId);
  });
});
