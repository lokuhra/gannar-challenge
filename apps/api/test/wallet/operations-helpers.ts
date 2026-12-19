import type {
  CancelRequest,
  DebitRequest,
  ErrorCode,
  OperationResponse,
  ParkedResponse,
  ReserveRequest,
  SettleRequest,
} from 'contracts';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import { ExpiryRepository } from '../../src/wallet/expiry.repository';
import { OperationsRepository, type OperationResult } from '../../src/wallet/operations.repository';
import { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { isLedgerConsistent, reserve, reserveRequest, type ReserveDraft } from './reserve-helpers';

/** The operations service wired to `pool`. */
export function operationsServiceFor(pool: Pool): OperationsService {
  return new OperationsService(new OperationsRepository(pool));
}

/** The expiry repository wired to `pool` (what the job calls). */
export function expiryFor(pool: Pool): ExpiryRepository {
  return new ExpiryRepository(pool);
}

/** The identity of a bet: what every operation request carries. */
export interface BetKey {
  readonly reserveId: string;
  readonly playerId: string;
}

export function debitRequest(bet: BetKey, amount = '10.00'): DebitRequest {
  return { reserveId: bet.reserveId, playerId: bet.playerId, amount };
}

export function settleRequest(
  bet: BetKey,
  result: SettleRequest['result'],
  payout = '0.00',
): SettleRequest {
  return { reserveId: bet.reserveId, playerId: bet.playerId, result, payout };
}

export function cancelRequest(bet: BetKey, reason?: string): CancelRequest {
  const request: CancelRequest = { reserveId: bet.reserveId, playerId: bet.playerId };
  if (reason !== undefined) request.reason = reason;
  return request;
}

/** Reserves `draft` and asserts it was accepted (10.00 at 2.00 unless overridden). */
export async function acceptedBet(
  service: ReserveService,
  draft: ReserveDraft,
): Promise<ReserveRequest> {
  const request = reserveRequest(draft);
  const response = await reserve(service, request);
  expect(response.decision, JSON.stringify(response.reasonCodes)).toBe('ACCEPTED');
  return request;
}

/** Asserts a 200 operation answer (applied now or replayed) and returns its body. */
export function answered(result: OperationResult): OperationResponse {
  expect(result).toMatchObject({ status: 200 });
  expect(['APPLIED', 'REPLAY']).toContain(result.kind);
  return (result as { response: OperationResponse }).response;
}

/** Asserts a 202 PARKED answer and returns its body. */
export function parked(result: OperationResult): ParkedResponse {
  expect(result).toMatchObject({ status: 202, response: { status: 'PARKED' } });
  return (result as { response: ParkedResponse }).response;
}

/** Asserts a rejection with `status` and contract `code`. */
export function expectRejected(result: OperationResult, status: number, code: ErrorCode): void {
  expect(result).toMatchObject({ kind: 'REJECTED', status, code });
}

/** Ledger kinds of one bet, in posting order. */
export async function ledgerKinds(pool: Pool, reserveId: string): Promise<string[]> {
  const { rows } = await pool.query<{ kind: string }>(
    'SELECT kind FROM ledger WHERE reserve_id = $1 ORDER BY entry_id',
    [reserveId],
  );
  return rows.map((row) => row.kind);
}

export interface BetRow {
  readonly state: string;
  readonly settleResult: string | null;
  readonly payout: string | null;
  readonly isDebited: boolean;
}

export async function betRow(pool: Pool, reserveId: string): Promise<BetRow | undefined> {
  const { rows } = await pool.query<BetRow>(
    `SELECT state, settle_result AS "settleResult", payout::text AS payout,
            debited_at IS NOT NULL AS "isDebited"
     FROM bets WHERE reserve_id = $1`,
    [reserveId],
  );
  return rows[0];
}

/** Moves the hold deadline of a bet into the past (the TTL elapsed). */
export async function elapseHold(pool: Pool, reserveId: string): Promise<void> {
  await pool.query(
    "UPDATE bets SET expires_at = now() - interval '1 second' WHERE reserve_id = $1",
    [reserveId],
  );
}

/**
 * conventions/03 invariants for one player after a money scenario: ledger reconciles with the
 * wallet, no negative balance or hold, hold within balance, exposure equals the open bets'
 * liability. T07 turns this into the reconciliation service.
 */
export async function expectReconciled(pool: Pool, playerId: string): Promise<void> {
  expect(await isLedgerConsistent(pool, playerId)).toBe(true);
  const { rows } = await pool.query<{ ok: boolean; held_ok: boolean; exposure_ok: boolean }>(
    `SELECT w.balance >= 0 AND w.held >= 0 AND w.held <= w.balance AS ok,
            w.held = coalesce((SELECT sum(stake) FROM bets b
                               WHERE b.player_id = w.player_id AND b.state = 'RESERVED'), 0) AS held_ok,
            w.exposure = coalesce((SELECT sum(net_liability) FROM bets b
                                   WHERE b.player_id = w.player_id
                                     AND b.state IN ('RESERVED', 'DEBITED')), 0) AS exposure_ok
     FROM wallets w WHERE w.player_id = $1`,
    [playerId],
  );
  expect(rows[0]).toEqual({ ok: true, held_ok: true, exposure_ok: true });
}

/** Everything a rejected operation must leave untouched, for before/after comparison. */
export async function snapshot(pool: Pool, bet: BetKey): Promise<unknown> {
  const { rows } = await pool.query(
    `SELECT
       (SELECT row_to_json(w) FROM (SELECT balance, held, exposure FROM wallets
                                    WHERE player_id = $2) w) AS wallet,
       (SELECT count(*)::int FROM ledger WHERE player_id = $2) AS ledger,
       (SELECT row_to_json(b) FROM (SELECT state, settle_result, payout, debited_at, settled_at,
                                           cancelled_at, expired_at FROM bets
                                    WHERE reserve_id = $1) b) AS bet,
       (SELECT count(*)::int FROM operations WHERE reserve_id = $1) AS operations,
       (SELECT count(*)::int FROM inbox_events WHERE reserve_id = $1) AS inbox,
       (SELECT count(*)::int FROM tombstones WHERE reserve_id = $1) AS tombstones,
       (SELECT count(*)::int FROM dead_letters WHERE reserve_id = $1
                                       AND reason <> 'REFUSED_RESULT') AS dead_letters,
       (SELECT coalesce(sum(used), 0)::text FROM event_liability) AS event_liability`,
    [bet.reserveId, bet.playerId],
  );
  return rows[0];
}
