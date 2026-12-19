import {
  ErrorCodeSchema,
  type CancelRequest,
  type DebitRequest,
  type ErrorCode,
  type OperationKind,
  type OperationResponse,
  type ParkedResponse,
  type SettleRequest,
} from 'contracts';
import { DatabaseError, type Pool } from 'pg';

/** A validated provider request of one of the three operations. */
export type OperationRequest = DebitRequest | SettleRequest | CancelRequest;

/** What a debit, settle or cancel answers (spec 003). */
export type OperationResult =
  | {
      /** APPLIED: done now. PARKED: bet unknown, stored durably (202). REPLAY: stored response. */
      readonly kind: 'APPLIED' | 'PARKED' | 'REPLAY';
      readonly status: number;
      readonly response: OperationResponse | ParkedResponse;
    }
  | { readonly kind: 'CONFLICT' }
  | {
      /** Invalid transition, expired hold or payout above potential: nothing was changed. */
      readonly kind: 'REJECTED';
      readonly status: number;
      readonly code: ErrorCode;
      readonly message: string;
    };

/** One PL/pgSQL function per operation (D007); the function names are constants, never input. */
const OPERATION_SQL: Readonly<Record<OperationKind, string>> = {
  DEBIT: 'SELECT wallet_debit($1::jsonb, $2) AS result',
  SETTLE: 'SELECT wallet_settle($1::jsonb, $2) AS result',
  CANCEL: 'SELECT wallet_cancel($1::jsonb, $2) AS result',
};

/** A refused result kept for the review; a parked event dead-lettered later replaces it. */
const KEEP_REFUSED_RESULT_SQL = `
  INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
  VALUES ('SETTLE', $1, $2::jsonb, decode($3, 'hex'), 'REFUSED_RESULT', now())
  ON CONFLICT ON CONSTRAINT dead_letters_once DO NOTHING`;

/** SQLSTATE raised by the operation functions: `GW` + HTTP status, message = contract code (D105). */
const OPERATION_ERROR_PATTERN = /^GW(\d{3})$/;

function asRejection(error: unknown): OperationResult | null {
  if (!(error instanceof DatabaseError) || error.code === undefined) return null;
  const match = OPERATION_ERROR_PATTERN.exec(error.code);
  const code = ErrorCodeSchema.safeParse(error.message);
  if (!match?.[1] || !code.success) return null;
  return {
    kind: 'REJECTED',
    status: Number(match[1]),
    code: code.data,
    message: error.detail ?? error.message,
  };
}

/**
 * SQL access for debit, settle and cancel: one round trip each. A business rejection is raised by
 * the function (so the whole call, idempotency key included, rolls back) and mapped here.
 */
export class OperationsRepository {
  constructor(private readonly pool: Pool) {}

  async run(
    operation: OperationKind,
    request: OperationRequest,
    payloadHash: string,
  ): Promise<OperationResult> {
    try {
      const { rows } = await this.pool.query<{ result: OperationResult }>(
        OPERATION_SQL[operation],
        [JSON.stringify(request), payloadHash],
      );
      const result = rows[0]?.result;
      if (!result) throw new Error(`${operation} returned no row`);
      return result;
    } catch (error) {
      const rejection = asRejection(error);
      if (!rejection) throw error;
      if (operation === 'SETTLE' && rejection.kind === 'REJECTED') {
        await this.keepRefusedResult(request, payloadHash, rejection);
      }
      return rejection;
    }
  }

  /**
   * F3 (D150): the refusal rolled the whole call back, so the result would leave no trace. Keep it
   * in `dead_letters` in its own statement (money, bet and key untouched). The first refusal of a
   * key is the one kept. A failure here never hides the 409 the provider must get.
   */
  private async keepRefusedResult(
    request: OperationRequest,
    payloadHash: string,
    refusal: Extract<OperationResult, { kind: 'REJECTED' }>,
  ): Promise<void> {
    const payload = {
      ...request,
      refusal: { status: refusal.status, code: refusal.code, message: refusal.message },
    };
    try {
      await this.pool.query(KEEP_REFUSED_RESULT_SQL, [
        request.reserveId,
        JSON.stringify(payload),
        payloadHash,
      ]);
    } catch {
      // Best effort: the refusal itself is already decided.
    }
  }
}
