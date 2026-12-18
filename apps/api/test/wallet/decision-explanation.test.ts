import { LimitCheckSchema, StageTimingsSchema, type LimitCheck } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  countRows,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
} from './reserve-helpers';

// spec 002 CA-7: a rejected reserve writes a decision with reason codes, signal values and the
// limits compared, and no ledger row. Accepted decisions carry the same explanation.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);

interface DecisionRow {
  decision: string;
  reason_codes: string[];
  risk_level: string;
  score: number;
  rule_set_version: number;
  request_count: number;
  timings: unknown;
  explanation: {
    limitChecks: unknown[];
    signals: unknown[];
    stake: string;
    potentialPayout: string;
    currency: string;
    selections: unknown[];
    balanceBefore: unknown;
    balanceAfter: unknown;
  };
}

async function decisionRow(reserveId: string): Promise<DecisionRow> {
  const { rows } = await db.pool.query<DecisionRow>(
    `SELECT decision, reason_codes::text[] AS reason_codes, risk_level, score, rule_set_version,
            request_count, timings, explanation
     FROM decisions WHERE reserve_id = $1`,
    [reserveId],
  );
  const row = rows[0];
  if (!row) throw new Error('decision not written');
  return row;
}

function checksOf(row: DecisionRow): LimitCheck[] {
  return row.explanation.limitChecks.map((check) => LimitCheckSchema.parse(check));
}

beforeAll(async () => {
  await createPlayer(db.pool, 'exp-1', 10_000n);
});

const limit = (
  code: LimitCheck['code'],
  value: string,
  max: string,
  isPassed: boolean,
): LimitCheck => ({
  code,
  value,
  limit: max,
  isPassed,
});

const ACCEPTED_CHECK_CODES = [
  'INSUFFICIENT_FUNDS',
  'STAKE_BELOW_MIN',
  'STAKE_ABOVE_MAX',
  'PAYOUT_ABOVE_MAX',
  'PLAYER_EXPOSURE_LIMIT',
  'EVENT_LIABILITY_LIMIT',
  'VELOCITY_LIMIT',
  'TOO_MANY_SELECTIONS',
  'ODDS_OUT_OF_RANGE',
  'PAYOUT_MISMATCH',
  'CURRENCY_MISMATCH',
  'DUPLICATE_SELECTION',
] as const;

describe('spec 002 CA-7: explanation of a rejected reserve', () => {
  const request = reserveRequest({
    playerId: 'exp-1',
    stake: '600.00',
    selections: [selection('EXP-EV', '1.00')],
    potentialPayout: '600.00',
  });
  let row: DecisionRow;

  beforeAll(async () => {
    await reserve(reserveServiceFor(db.pool), request);
    row = await decisionRow(request.reserveId);
  });

  it('stores every failed reason code in enum order, level, score and rule-set version', () => {
    expect(row).toMatchObject({
      decision: 'REJECTED',
      risk_level: 'LOW',
      score: 0,
      rule_set_version: 1,
    });
    expect(row.reason_codes).toEqual([
      'INSUFFICIENT_FUNDS',
      'STAKE_ABOVE_MAX',
      'ODDS_OUT_OF_RANGE',
    ]);
  });

  it('stores the failed and the passed limit checks with the compared values', () => {
    const checks = checksOf(row);
    expect(checks).toContainEqual(limit('STAKE_ABOVE_MAX', '600.00', '500.00', false));
    expect(checks).toContainEqual(limit('INSUFFICIENT_FUNDS', '600.00', '100.00', false));
    expect(checks).toContainEqual(limit('ODDS_OUT_OF_RANGE', '1.00', '1.01', false));
    expect(checks).toContainEqual(limit('STAKE_BELOW_MIN', '600.00', '0.10', true));
    expect(checks).toContainEqual(limit('TOO_MANY_SELECTIONS', '1', '10', true));
  });

  it('stores signals, the bet, the unchanged balance, the request count and stage timings', () => {
    expect(row.explanation.signals).toEqual([]);
    expect(row.explanation).toMatchObject({
      stake: '600.00',
      potentialPayout: '600.00',
      currency: 'USD',
    });
    expect(row.explanation.selections).toEqual(request.selections);
    expect(row.explanation.balanceAfter).toEqual(row.explanation.balanceBefore);
    expect(row.request_count).toBe(1);
    const timings = StageTimingsSchema.parse(row.timings);
    expect(timings.totalMs).toBeGreaterThanOrEqual(timings.dbMs);
  });

  it('writes no ledger row', async () => {
    expect(await countRows(db.pool, 'ledger', 'exp-1')).toBe(0);
  });
});

// T40a item 1: 500.00 over five legs at odds 100 expects 5,000,000,000,000.00, above the largest
// Money (999,999,999,999.99). The check used to format it as Money and throw (500); the bet must
// be REJECTED with its decision row, the expected payout reported as an exact decimal string.
describe('spec 002 CA-7: a long-odds accumulator whose expected payout passes the money maximum', () => {
  const legs = ['ACCA-1', 'ACCA-2', 'ACCA-3', 'ACCA-4', 'ACCA-5'].map((eventId) =>
    selection(eventId, '100'),
  );
  const request = reserveRequest({
    playerId: 'exp-acca',
    stake: '500.00',
    selections: legs,
    potentialPayout: '999999999999.99',
  });
  let response: Awaited<ReturnType<typeof reserve>>;
  let row: DecisionRow;

  beforeAll(async () => {
    await createPlayer(db.pool, 'exp-acca', 100_000n);
    response = await reserve(reserveServiceFor(db.pool), request);
    row = await decisionRow(request.reserveId);
  });

  it('is REJECTED (not a server error) with the payout and exposure reasons', () => {
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual([
      'PAYOUT_ABOVE_MAX',
      'PLAYER_EXPOSURE_LIMIT',
      'PAYOUT_MISMATCH',
    ]);
    expect(row.decision).toBe('REJECTED');
  });

  it('reports the exact expected payout as the PAYOUT_MISMATCH limit', () => {
    expect(checksOf(row)).toContainEqual(
      limit('PAYOUT_MISMATCH', '999999999999.99', '5000000000000.00', false),
    );
  });

  it('leaves the balance untouched and writes no ledger row', async () => {
    expect(row.explanation.balanceAfter).toEqual(row.explanation.balanceBefore);
    expect(await countRows(db.pool, 'ledger', 'exp-acca')).toBe(0);
  });
});

describe('spec 002 CA-7: explanation of an accepted reserve', () => {
  const request = reserveRequest({
    playerId: 'exp-1',
    stake: '10.00',
    selections: [selection('EXP-EV', '2.00')],
  });
  let row: DecisionRow;

  beforeAll(async () => {
    await reserve(reserveServiceFor(db.pool), request);
    row = await decisionRow(request.reserveId);
  });

  it('stores every evaluated limit as passed, including event liability', () => {
    expect(row).toMatchObject({ decision: 'ACCEPTED', reason_codes: [], request_count: 2 });
    const checks = checksOf(row);
    expect(checks.every((check) => check.isPassed)).toBe(true);
    const codes = new Set(checks.map((check) => check.code));
    for (const code of ACCEPTED_CHECK_CODES) expect(codes, code).toContain(code);
    expect(checks).toContainEqual(limit('EVENT_LIABILITY_LIMIT', '10.00', '2000000.00', true));
  });

  it('stores the balance after the hold', () => {
    expect(row.explanation.balanceAfter).toMatchObject({ held: '10.00', available: '90.00' });
  });
});
