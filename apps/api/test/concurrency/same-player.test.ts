import type { ReserveRequest, ReserveResponse } from 'contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationResult } from '../../src/wallet/operations.repository';
import { createPlayer } from '../db/fixtures';
import { createTestPool, useTestDatabase, type TestDatabase } from '../db/test-database';
import { debitRequest, operationsServiceFor } from '../wallet/operations-helpers';
import { assertReconciled, useReconciliation } from '../wallet/reconciliation-helper';
import {
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
  type WalletState,
} from '../wallet/reserve-helpers';
import {
  SCENARIO_POOL_SIZE,
  describeErrors,
  duplicatedLedgerRows,
  reconciliationViolations,
  settleAll,
  useNaiveVariant,
} from './concurrency-helpers';

// spec 002 CA-2 and spec 003 CA-2: 200 concurrent reserves of ONE player (same instant) never let the
// balance go negative, never hold more than the balance, never let the open exposure pass the cap,
// and every accepted bet is charged exactly once. The wallet row lock (conventions/03) is the only
// thing that serialises them; the naive describe removes it and the same checks must catch it.

const REQUESTS = 200;
/** Rule set 2: v1 with velocity out of the way of a 200-request burst. */
const BURST_VERSION = 2;
/** Rule set 3: as 2, with the player exposure cap at 30.00. */
const EXPOSURE_VERSION = 3;
const EXPOSURE_CAP = 3_000n;
/** 50.00 at 1.00 per bet: exactly 50 bets are affordable. */
const FUNDS_BALANCE = 5_000n;
const STAKE = 100n;

async function publishBurstRuleSets(pool: Pool): Promise<void> {
  await publishRuleSet(pool, BURST_VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '1000' } },
  }));
  await publishRuleSet(pool, EXPOSURE_VERSION, (rules) => ({
    ...rules,
    limits: {
      ...rules.limits,
      velocityPer10s: { base: '1000' },
      playerExposure: { base: '30.00' },
    },
  }));
}

/** 200 reserves of 1.00 at odds 2.00 (net liability 1.00 each) for one player, all at once. */
function burst(playerId: string): ReserveRequest[] {
  return Array.from({ length: REQUESTS }, () =>
    reserveRequest({ playerId, stake: '1.00', selections: [selection(`${playerId}-EV`)] }),
  );
}

interface BurstOutcome {
  readonly accepted: readonly ReserveRequest[];
  readonly responses: readonly ReserveResponse[];
  readonly problems: string[];
}

/** Fires the burst through `pool` and lists every broken expectation about the answers. */
async function fireBurst(
  pool: Pool,
  version: number,
  requests: readonly ReserveRequest[],
): Promise<BurstOutcome> {
  const service = reserveServiceFor(pool, version);
  const settled = await settleAll(requests.map((request) => reserve(service, request)));
  const acceptedIds = new Set(
    settled.values.filter((item) => item.decision === 'ACCEPTED').map((item) => item.reserveId),
  );
  return {
    accepted: requests.filter((request) => acceptedIds.has(request.reserveId)),
    responses: settled.values,
    problems: describeErrors(settled.errors),
  };
}

function rejectionProblems(responses: readonly ReserveResponse[], reason: string): string[] {
  return responses
    .filter((item) => item.decision === 'REJECTED' && item.reasonCodes.join() !== reason)
    .map(
      (item) => `${item.reserveId} rejected for ${item.reasonCodes.join()} instead of ${reason}`,
    );
}

/**
 * Funds-bound burst, then every accepted bet debited concurrently: returns the list of broken
 * invariants (empty when the guarantees hold).
 */
async function fundsScenario(db: TestDatabase, pool: Pool, playerId: string): Promise<string[]> {
  const outcome = await fireBurst(pool, BURST_VERSION, burst(playerId));
  const problems = [
    ...outcome.problems,
    ...rejectionProblems(outcome.responses, 'INSUFFICIENT_FUNDS'),
  ];
  const affordable = Number(FUNDS_BALANCE / STAKE);
  if (outcome.accepted.length !== affordable) {
    problems.push(
      `accepted ${String(outcome.accepted.length)} reserves, ${String(affordable)} affordable`,
    );
  }

  const operations = operationsServiceFor(pool);
  const debits = await settleAll(
    outcome.accepted.map((request) => operations.debit(debitRequest(request, '1.00'))),
  );
  problems.push(...describeErrors(debits.errors));
  problems.push(...notApplied(debits.values));

  const wallet = await walletState(db.pool, playerId);
  if (wallet.balance < 0n) problems.push(`negative balance ${String(wallet.balance)}`);
  const expected = FUNDS_BALANCE - BigInt(outcome.accepted.length) * STAKE;
  if (wallet.balance !== expected || wallet.held !== 0n) {
    problems.push(`wallet ${formatWallet(wallet)}, expected balance ${String(expected)} held 0`);
  }
  problems.push(...(await duplicatedLedgerRows(db.pool)));
  return problems;
}

/** Exposure-bound burst (balance is ample): returns the list of broken invariants. */
async function exposureScenario(db: TestDatabase, pool: Pool, playerId: string): Promise<string[]> {
  const outcome = await fireBurst(pool, EXPOSURE_VERSION, burst(playerId));
  const problems = [
    ...outcome.problems,
    ...rejectionProblems(outcome.responses, 'PLAYER_EXPOSURE_LIMIT'),
  ];
  const fitting = Number(EXPOSURE_CAP / STAKE);
  if (outcome.accepted.length !== fitting) {
    problems.push(
      `accepted ${String(outcome.accepted.length)} reserves, ${String(fitting)} fit the exposure cap`,
    );
  }
  const { rows } = await db.pool.query<{ open: string }>(
    `SELECT coalesce(sum(net_liability), 0)::text AS open FROM bets
     WHERE player_id = $1 AND state IN ('RESERVED', 'DEBITED')`,
    [playerId],
  );
  const open = BigInt(rows[0]?.open ?? '0');
  if (open > EXPOSURE_CAP)
    problems.push(`open exposure ${String(open)} above cap ${String(EXPOSURE_CAP)}`);
  const wallet = await walletState(db.pool, playerId);
  if (wallet.exposure !== open || wallet.held !== open) {
    problems.push(`wallet ${formatWallet(wallet)}, open bets ${String(open)}`);
  }
  return problems;
}

function notApplied(results: readonly OperationResult[]): string[] {
  return results
    .filter((result) => result.kind !== 'APPLIED')
    .map((result) => `debit answered ${JSON.stringify(result)}`);
}

function formatWallet(wallet: WalletState): string {
  return `balance ${String(wallet.balance)} held ${String(wallet.held)} exposure ${String(wallet.exposure)}`;
}

/** A dedicated pool of SCENARIO_POOL_SIZE connections for the burst of one describe. */
function useScenarioPool(db: TestDatabase): () => Pool {
  let pool: Pool | undefined;
  beforeAll(async () => {
    pool = createTestPool(db.url, SCENARIO_POOL_SIZE);
    await publishBurstRuleSets(db.pool);
    await createPlayer(db.pool, 'funds', FUNDS_BALANCE);
    await createPlayer(db.pool, 'exposure', 100_000n);
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
  });
  return () => {
    if (!pool) throw new Error('scenario pool not ready');
    return pool;
  };
}

describe('real implementation: 200 concurrent reserves of one player', { timeout: 120_000 }, () => {
  const db = useTestDatabase();
  // spec 003 CA-11: clean reconciliation after every scenario.
  useReconciliation(db);
  const scenarioPool = useScenarioPool(db);

  it('spec 002 CA-2 / spec 003 CA-2: holds exactly the affordable bets, charges each once, balance never negative', async () => {
    expect(await fundsScenario(db, scenarioPool(), 'funds')).toEqual([]);
    expect(await walletState(db.pool, 'funds')).toEqual({
      balance: 0n,
      held: 0n,
      exposure: 5_000n,
    });
    await assertReconciled(db.pool);
  });

  it('spec 002 CA-2: the open exposure of one player never passes the cap', async () => {
    expect(await exposureScenario(db, scenarioPool(), 'exposure')).toEqual([]);
    await assertReconciled(db.pool);
  });
});

// conventions/13: proves the checks above detect the bug they guard against.
describe(
  'naive wallet_reserve without the wallet row lock (detection)',
  { timeout: 120_000 },
  () => {
    const db = useTestDatabase();
    useNaiveVariant(db, 'naive/t11-no-wallet-lock.sql');
    const scenarioPool = useScenarioPool(db);

    it('the funds burst over-holds and the checks and reconciliation report it', async () => {
      const problems = await fundsScenario(db, scenarioPool(), 'funds');

      expect(problems.join('\n')).toMatch(/accepted \d+ reserves, 50 affordable/);
      expect(await reconciliationViolations(db.pool)).not.toEqual([]);
    });

    it('the exposure burst passes the cap and the checks and reconciliation report it', async () => {
      const problems = await exposureScenario(db, scenarioPool(), 'exposure');

      expect(problems.join('\n')).toMatch(/open exposure \d+ above cap 3000/);
      // The reconciliation compares the cap with the wallet projection, which the lost updates kept
      // low, so it reports the breach as EXPOSURE_MISMATCH (projection vs open bets), not as
      // PLAYER_EXPOSURE_ABOVE_CAP; either way its status is MISMATCH (D113).
      expect(await reconciliationViolations(db.pool)).toContain('EXPOSURE_MISMATCH');
    });
  },
);
