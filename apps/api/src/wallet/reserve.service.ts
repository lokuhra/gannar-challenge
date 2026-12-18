import { performance } from 'node:perf_hooks';
import { parseMoney, type ReserveRequest } from 'contracts';
import { reserveFingerprint } from './payload-hash';
import { evaluatePureChecks, isLiveBet } from './reserve-checks';
import type { ReserveRepository, ReserveResult } from './reserve.repository';
import type { RuleSetSource } from './rule-set.source';

export type ReserveOutcome = ReserveResult;

/**
 * Reserve use case: pure checks in TypeScript, then one call to `wallet_reserve`, which applies
 * the hard limits under the wallet lock and records the decision (specs 002 and 003).
 */
export class ReserveService {
  constructor(
    private readonly repository: ReserveRepository,
    private readonly ruleSets: RuleSetSource,
  ) {}

  /** `parseMs` is the time already spent parsing and validating the request (stage timings). */
  async reserve(request: ReserveRequest, parseMs = 0): Promise<ReserveOutcome> {
    const riskStartedAt = performance.now();
    const { version, rules } = await this.ruleSets.current();
    const checks = evaluatePureChecks(request, rules);
    const riskMs = performance.now() - riskStartedAt;
    return this.repository.reserve({
      reserveId: request.reserveId,
      playerId: request.playerId,
      currency: request.currency,
      stakeMinor: parseMoney(request.stake).toString(),
      potentialPayoutMinor: parseMoney(request.potentialPayout).toString(),
      isLive: isLiveBet(request),
      eventIds: request.selections.map((selection) => selection.eventId),
      selections: request.selections,
      payloadHash: reserveFingerprint(request),
      ruleSetVersion: version,
      precheckReasons: checks.reasonCodes,
      precheckLimitChecks: checks.limitChecks,
      timings: { parseMs: roundMs(parseMs), riskMs: roundMs(riskMs) },
    });
  }
}

const MS_DECIMALS = 1_000;

function roundMs(milliseconds: number): number {
  return Math.round(milliseconds * MS_DECIMALS) / MS_DECIMALS;
}
