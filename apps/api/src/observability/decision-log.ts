import { Logger } from '@nestjs/common';
import type { LimitCheck, ReasonCode, RiskLevel, StageTimings } from 'contracts';

/** The one structured line per reserve decision (conventions/06). */
export interface DecisionLogLine {
  readonly requestId: string;
  readonly reserveId: string;
  readonly decisionId: string;
  readonly playerId: string;
  readonly decision: 'ACCEPTED' | 'REJECTED';
  readonly reasonCodes: readonly ReasonCode[];
  readonly riskLevel: RiskLevel;
  readonly ruleSetVersion: number;
  /** Checks compared in the API, with the value and the limit; the full set is in the decisions row. */
  readonly limitChecks: readonly LimitCheck[];
  readonly timings: StageTimings;
}

/** Port for the decision log, so tests can read the lines. */
export interface DecisionLog {
  record(line: DecisionLogLine): void;
}

/** Injection token for {@link DecisionLog}. */
export const DECISION_LOG = Symbol('DECISION_LOG');

/** Writes the line through the application logger (pino, JSON). */
export class PinoDecisionLog implements DecisionLog {
  private readonly logger = new Logger('Decision');

  record(line: DecisionLogLine): void {
    this.logger.log({ ...line, message: 'decision' });
  }
}
