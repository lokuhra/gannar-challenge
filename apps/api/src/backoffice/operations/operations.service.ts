import { SignalCodeSchema, type OperationsView } from 'contracts';
import type { OperationsRepository } from './operations.repository';
import { WINDOW_SECONDS } from './operations.repository';

const BUCKET_SECONDS = 10;
const TOP_SIGNALS = 3;
const DECIMALS = 1000;
const round = (value: number): number => Math.round(value * DECIMALS) / DECIMALS;

/** The live operations view (T64) from the decision log: every replica, the last five minutes. */
export class OperationsService {
  constructor(private readonly repository: OperationsRepository) {}

  async view(): Promise<OperationsView> {
    const [buckets, stages, split, reasons, worst] = await Promise.all([
      this.repository.buckets(),
      this.repository.stages(),
      this.repository.split(),
      this.repository.reasons(),
      this.repository.worst(),
    ]);
    return {
      windowSeconds: WINDOW_SECONDS,
      generatedAt: new Date().toISOString(),
      requestsPerSecond: buckets.map((bucket) => ({
        at: bucket.at.toISOString(),
        perSecond: bucket.total / BUCKET_SECONDS,
      })),
      stages: stages.map((row) => ({
        stage: row.stage as OperationsView['stages'][number]['stage'],
        count: row.count,
        p50Ms: round(row.p50),
        p95Ms: round(row.p95),
        p99Ms: round(row.p99),
      })),
      accepted: split['ACCEPTED'] ?? 0,
      rejected: split['REJECTED'] ?? 0,
      rejectionsByReason: reasons,
      worst: worst.map((row) => ({
        decisionId: row.decision_id,
        reserveId: row.reserve_id,
        playerId: row.player_id,
        decision: row.decision,
        reasonCodes: row.reason_codes as OperationsView['worst'][number]['reasonCodes'],
        riskLevel: row.risk_level as OperationsView['worst'][number]['riskLevel'],
        score: row.score,
        totalMs: round(row.total_ms),
        createdAt: row.created_at.toISOString(),
        topSignals: row.signals
          .filter((signal) => signal.points > 0)
          .sort((a, b) => b.points - a.points)
          .slice(0, TOP_SIGNALS)
          .map((signal) => SignalCodeSchema.parse(signal.code)),
      })),
    };
  }
}
