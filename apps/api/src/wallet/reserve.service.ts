import { performance } from 'node:perf_hooks';
import { parseMoney, type ReserveRequest } from 'contracts';
import { reserveFingerprint } from './payload-hash';
import { evaluatePureChecks, isLiveBet, type PriceGuard } from './reserve-checks';
import type { ReserveRepository, ReserveResult } from './reserve.repository';
import { reportRiskEvent, type RiskEvents } from './risk-events';
import type { ReserveObserver } from '../observability/reserve-telemetry';
import type { RuleSetSource } from './rule-set.source';

export type ReserveOutcome = ReserveResult;

/**
 * Reserve use case: pure checks in TypeScript, then one call to `wallet_reserve`, which applies
 * the hard limits under the wallet lock and records the decision (specs 002 and 003).
 */
/** Optional collaborators: the telemetry observer and the server-side price guard (T47). */
export interface ReserveExtras {
  readonly observer?: ReserveObserver;
  readonly prices?: PriceGuard;
}

export class ReserveService {
  constructor(
    private readonly repository: ReserveRepository,
    private readonly ruleSets: RuleSetSource,
    private readonly riskEvents?: RiskEvents,
    private readonly extras: ReserveExtras = {},
  ) {}

  /** `parseMs` is the time already spent parsing and validating the request (stage timings). */
  async reserve(request: ReserveRequest, parseMs = 0, requestId = ''): Promise<ReserveOutcome> {
    const riskStartedAt = performance.now();
    const { version, rules } = await this.ruleSets.current();
    const checks = evaluatePureChecks(request, rules, this.extras.prices);
    const riskMs = performance.now() - riskStartedAt;
    const dbStartedAt = performance.now();
    const outcome = await this.repository.reserve({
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
      ...(checks.pricedAt === undefined ? {} : { pricedAt: checks.pricedAt }),
      timings: { parseMs: roundMs(parseMs), riskMs: roundMs(riskMs) },
    });
    const dbMs = performance.now() - dbStartedAt;
    this.extras.observer?.observed({
      requestId,
      request,
      kind: outcome.kind,
      ...(outcome.kind === 'CONFLICT' ? {} : { response: outcome.response }),
      limitChecks: checks.limitChecks,
      timings: {
        parseMs: roundMs(parseMs),
        riskMs: roundMs(riskMs),
        dbMs: roundMs(dbMs),
        totalMs: roundMs(parseMs + riskMs + dbMs),
      },
    });
    // spec 002: the level is recomputed right after the event; replays are not new events.
    const { riskEvents } = this;
    if (outcome.kind === 'DECIDED' && riskEvents) {
      const { response } = outcome;
      await reportRiskEvent('reserve', () => riskEvents.reserveDecided(request, response));
    }
    return outcome;
  }
}

const MS_DECIMALS = 1_000;

function roundMs(milliseconds: number): number {
  return Math.round(milliseconds * MS_DECIMALS) / MS_DECIMALS;
}
