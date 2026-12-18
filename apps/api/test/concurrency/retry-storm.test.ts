import { parseMoney, type ReserveRequest, type ReserveResponse } from 'contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationResult } from '../../src/wallet/operations.repository';
import type { OperationsService } from '../../src/wallet/operations.service';
import { createTestPool, useTestDatabase, type TestDatabase } from '../db/test-database';
import {
  cancelRequest,
  debitRequest,
  ledgerKinds,
  operationsServiceFor,
  settleRequest,
} from '../wallet/operations-helpers';
import { assertReconciled, useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, reserveServiceFor, walletState } from '../wallet/reserve-helpers';
import type { ReserveService } from '../../src/wallet/reserve.service';
import {
  SCENARIO_POOL_SIZE,
  createPlayers,
  describeErrors,
  duplicatedLedgerRows,
  settleAll,
  useNaiveVariant,
} from './concurrency-helpers';

// Retry storm (conventions/04; spec 003 CA-2 together with the idempotency CAs CA-3/CA-4): 100 bets
// of 10 players live their whole life at once, and every request of every step (reserve, debit,
// settle or cancel) is sent 3 times: two copies at the same instant and a third after the first
// answer arrived. Exactly one effect per operation key: one decision, one ledger row per movement,
// every copy answered with the same stored response, and every balance exact. The naive describe
// swaps in the T06 check-then-insert claim (no unique operation key) and the checks must catch it.

const PLAYERS = 10;
const BETS_PER_PLAYER = 10;
const OPENING = 100_000n;
const STAKE = '10.00';

type Fate = 'WON' | 'LOST' | 'CANCEL_DEBITED' | 'CANCEL_RESERVED';
const FATES: readonly Fate[] = ['WON', 'LOST', 'CANCEL_DEBITED', 'CANCEL_RESERVED'];
const LEDGER_OF: Readonly<Record<Fate, readonly string[]>> = {
  WON: ['HOLD', 'DEBIT', 'PAYOUT'],
  LOST: ['HOLD', 'DEBIT'],
  CANCEL_DEBITED: ['HOLD', 'DEBIT', 'REFUND'],
  CANCEL_RESERVED: ['HOLD', 'RELEASE'],
};

interface Bet {
  readonly request: ReserveRequest;
  readonly fate: Fate;
}

/** Sends `send` 3 times: two at once, the third once the first answer is back. */
async function storm<T>(send: () => Promise<T>): Promise<{ answers: T[]; errors: unknown[] }> {
  const first = send();
  // Settled at once: a copy that rejects (the naive variant's bets_pkey) must have a handler before
  // the first answer is awaited, or Vitest reports an unhandled rejection.
  const settledSecond = settleAll([send()]);
  const settledFirst = await settleAll([first]);
  const settledThird = await settleAll([send()]);
  const secondSettled = await settledSecond;
  return {
    answers: [...settledFirst.values, ...secondSettled.values, ...settledThird.values],
    errors: [...settledFirst.errors, ...secondSettled.errors, ...settledThird.errors],
  };
}

/** Same body apart from the replay flag. */
function withoutReplayFlag(body: object): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...body };
  delete rest.idempotentReplay;
  return rest;
}

function reserveStormProblems(id: string, answers: readonly ReserveResponse[]): string[] {
  const problems: string[] = [];
  const bodies = new Set(answers.map((answer) => JSON.stringify(withoutReplayFlag(answer))));
  if (answers.length !== 3 || bodies.size !== 1) problems.push(`${id} reserve answers differ`);
  if (answers.filter((answer) => !answer.idempotentReplay).length !== 1) {
    problems.push(
      `${id} reserve decided ${String(answers.filter((answer) => !answer.idempotentReplay).length)} times`,
    );
  }
  if (answers.some((answer) => answer.decision !== 'ACCEPTED'))
    problems.push(`${id} reserve not accepted`);
  return problems;
}

function operationStormProblems(
  id: string,
  step: string,
  answers: readonly OperationResult[],
): string[] {
  const problems: string[] = [];
  const bodies = new Set(
    answers.map((answer) =>
      'response' in answer
        ? JSON.stringify(withoutReplayFlag(answer.response))
        : JSON.stringify(answer),
    ),
  );
  if (answers.length !== 3 || bodies.size !== 1) problems.push(`${id} ${step} answers differ`);
  const applied = answers.filter((answer) => answer.kind === 'APPLIED').length;
  if (applied !== 1) problems.push(`${id} ${step} applied ${String(applied)} times`);
  if (answers.some((answer) => answer.kind !== 'APPLIED' && answer.kind !== 'REPLAY')) {
    problems.push(`${id} ${step} answered ${JSON.stringify(answers.map((answer) => answer.kind))}`);
  }
  return problems;
}

/** One bet's whole life, each step stormed; returns the broken expectations of its answers. */
async function stormedLife(
  services: { reserve: ReserveService; operations: OperationsService },
  bet: Bet,
): Promise<string[]> {
  const { request, fate } = bet;
  const id = request.reserveId;
  const reserved = await storm(async () => {
    const outcome = await services.reserve.reserve(request);
    if (outcome.kind === 'CONFLICT') throw new Error('reserve conflict');
    return outcome.response;
  });
  const problems = [
    ...describeErrors(reserved.errors),
    ...reserveStormProblems(id, reserved.answers),
  ];
  if (reserved.answers.length === 0) return problems;

  const steps: { name: string; send: () => Promise<OperationResult> }[] = [];
  if (fate !== 'CANCEL_RESERVED') {
    steps.push({
      name: 'debit',
      send: () => services.operations.debit(debitRequest(request, STAKE)),
    });
  }
  if (fate === 'WON' || fate === 'LOST') {
    const payout = fate === 'WON' ? request.potentialPayout : '0.00';
    steps.push({
      name: 'settle',
      send: () => services.operations.settle(settleRequest(request, fate, payout)),
    });
  } else {
    steps.push({
      name: 'cancel',
      send: () => services.operations.cancel(cancelRequest(request, 'void')),
    });
  }
  for (const step of steps) {
    const answered = await storm(step.send);
    problems.push(
      ...describeErrors(answered.errors),
      ...operationStormProblems(id, step.name, answered.answers),
    );
  }
  return problems;
}

function storeBets(players: readonly string[]): Bet[] {
  return players.flatMap((playerId) =>
    Array.from({ length: BETS_PER_PLAYER }, (_, index) => ({
      request: reserveRequest({ playerId, stake: STAKE }),
      fate: FATES[index % FATES.length] ?? 'LOST',
    })),
  );
}

/** Money each fate moves from the opening balance once the bet is closed. */
function balanceChange(bet: Bet): bigint {
  const stake = parseMoney(bet.request.stake);
  if (bet.fate === 'WON') return parseMoney(bet.request.potentialPayout) - stake;
  return bet.fate === 'LOST' ? -stake : 0n;
}

/** Ledger, decisions and balances after the storm; returns every broken invariant. */
async function effectProblems(db: TestDatabase, bets: readonly Bet[]): Promise<string[]> {
  const problems = await duplicatedLedgerRows(db.pool);
  for (const bet of bets) {
    const kinds = await ledgerKinds(db.pool, bet.request.reserveId);
    if (kinds.join() !== LEDGER_OF[bet.fate].join()) {
      problems.push(`${bet.request.reserveId} (${bet.fate}) ledger ${kinds.join()}`);
    }
  }
  const { rows } = await db.pool.query<{ reserve_id: string; n: number }>(
    'SELECT reserve_id, count(*)::int AS n FROM decisions GROUP BY reserve_id HAVING count(*) <> 1',
  );
  problems.push(...rows.map((row) => `${row.reserve_id} has ${String(row.n)} decisions`));
  const players = [...new Set(bets.map((bet) => bet.request.playerId))];
  for (const playerId of players) {
    const expected = bets
      .filter((bet) => bet.request.playerId === playerId)
      .reduce((sum, bet) => sum + balanceChange(bet), OPENING);
    const wallet = await walletState(db.pool, playerId);
    if (wallet.balance !== expected || wallet.held !== 0n || wallet.exposure !== 0n) {
      problems.push(
        `${playerId} balance ${String(wallet.balance)} held ${String(wallet.held)}, expected ${String(expected)}`,
      );
    }
  }
  return problems;
}

async function stormScenario(
  db: TestDatabase,
  pool: Pool,
  players: readonly string[],
): Promise<string[]> {
  const bets = storeBets(players);
  const services = { reserve: reserveServiceFor(pool), operations: operationsServiceFor(pool) };
  const lives = await Promise.all(bets.map((bet) => stormedLife(services, bet)));
  return [...lives.flat(), ...(await effectProblems(db, bets))];
}

interface Fixture {
  readonly pool: () => Pool;
  readonly players: () => readonly string[];
}

function useFixture(db: TestDatabase): Fixture {
  let pool: Pool | undefined;
  let players: readonly string[] = [];
  beforeAll(async () => {
    pool = createTestPool(db.url, SCENARIO_POOL_SIZE);
    players = await createPlayers(db.pool, 'rs-', PLAYERS, OPENING);
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
  });
  return {
    pool: () => {
      if (!pool) throw new Error('scenario pool not ready');
      return pool;
    },
    players: () => players,
  };
}

describe('real implementation: retry storm over whole bet lives', { timeout: 120_000 }, () => {
  const db = useTestDatabase();
  // spec 003 CA-11: clean reconciliation after every scenario.
  useReconciliation(db);
  const fixture = useFixture(db);

  it('spec 003 CA-2/CA-3/CA-4: every request 3x (2 at once, 1 after the answer): one effect per operation key', async () => {
    expect(await stormScenario(db, fixture.pool(), fixture.players())).toEqual([]);
    await assertReconciled(db.pool);
  }, 120_000);
});

// conventions/13: proves the checks above detect the bug they guard against.
describe(
  'naive check-then-insert idempotency without a unique operation key (detection)',
  { timeout: 120_000 },
  () => {
    const db = useTestDatabase();
    useNaiveVariant(db, '../naive/t06-check-then-insert.sql');
    const fixture = useFixture(db);

    it('concurrent copies are processed as new requests and the checks report it', async () => {
      const problems = await stormScenario(db, fixture.pool(), fixture.players());

      expect(problems.join('\n')).toMatch(
        /answers differ|applied [02-9]+ times|decided [02-9]+ times|error 23505/,
      );
    }, 120_000);
  },
);
