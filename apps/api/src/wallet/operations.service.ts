import type { CancelRequest, DebitRequest, SettleRequest } from 'contracts';
import { payloadHash } from './payload-hash';
import type { OperationResult, OperationsRepository } from './operations.repository';

/**
 * Debit, settle and cancel use cases (spec 003). All the state-machine and money logic lives in the
 * PL/pgSQL functions under the wallet lock (D007); this layer fingerprints the payload for
 * idempotency and delegates.
 */
export class OperationsService {
  constructor(private readonly repository: OperationsRepository) {}

  /** Confirms the charge of a reserved bet; ALREADY_APPLIED when an earlier settle charged it. */
  debit(request: DebitRequest): Promise<OperationResult> {
    return this.repository.run('DEBIT', request, payloadHash(request));
  }

  /** Settles a bet; charges it first (implicit debit) when the debit has not arrived (D008). */
  settle(request: SettleRequest): Promise<OperationResult> {
    return this.repository.run('SETTLE', request, payloadHash(request));
  }

  /** Voids a bet: releases the hold, or refunds the stake when it was already charged. */
  cancel(request: CancelRequest): Promise<OperationResult> {
    const { reason, ...required } = request;
    const fingerprint = reason === undefined ? required : { ...required, reason };
    return this.repository.run('CANCEL', request, payloadHash(fingerprint));
  }
}
