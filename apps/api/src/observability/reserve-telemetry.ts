import type { LimitCheck, ReserveRequest, ReserveResponse, StageTimings } from 'contracts';
import type { DecisionLog } from './decision-log';
import type { MetricsService } from './metrics.service';

/** What the reserve use case tells the telemetry after it answered. */
export interface ReserveObservation {
  readonly requestId: string;
  readonly request: ReserveRequest;
  readonly kind: 'DECIDED' | 'REPLAY' | 'CONFLICT';
  readonly response?: ReserveResponse;
  readonly limitChecks: readonly LimitCheck[];
  readonly timings: StageTimings;
}

/** Port the reserve use case reports to (counters, stage histograms, the decision line). */
export interface ReserveObserver {
  observed(observation: ReserveObservation): void;
}

/** Injection token for {@link ReserveObserver}. */
export const RESERVE_OBSERVER = Symbol('RESERVE_OBSERVER');

export class ReserveTelemetry implements ReserveObserver {
  constructor(
    private readonly metrics: MetricsService,
    private readonly decisionLog: DecisionLog,
  ) {}

  observed({ requestId, request, kind, response, limitChecks, timings }: ReserveObservation): void {
    const outcome = kind === 'DECIDED' ? (response?.decision ?? 'DECIDED') : kind;
    this.metrics.recordOperation('reserve', outcome);
    // Replays and conflicts are not decisions: no stage timings, no decision line.
    if (kind !== 'DECIDED' || !response) return;
    this.metrics.recordStage('reserve', 'parse', timings.parseMs);
    this.metrics.recordStage('reserve', 'risk', timings.riskMs);
    this.metrics.recordStage('reserve', 'db', timings.dbMs);
    this.metrics.recordStage('reserve', 'total', timings.totalMs);
    this.decisionLog.record({
      requestId,
      reserveId: response.reserveId,
      decisionId: response.decisionId,
      playerId: request.playerId,
      decision: response.decision,
      reasonCodes: response.reasonCodes,
      riskLevel: response.riskLevel,
      ruleSetVersion: response.ruleSetVersion,
      limitChecks,
      timings,
    });
  }
}
