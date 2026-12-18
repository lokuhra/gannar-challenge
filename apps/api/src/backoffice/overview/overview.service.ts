import { RISK_LEVELS, type Overview, type OverviewReconciliationStatus } from 'contracts';
import type { ReconciliationService } from '../../reconciliation/reconciliation.service';
import type { OverviewRepository } from './overview.repository';

/**
 * The full reconciliation aggregates the whole ledger; the overview (polled, and pushed every
 * second over SSE) reuses one result for this long. `GET /reconciliation` always runs a fresh one.
 */
export const RECONCILIATION_REFRESH_MS = 30_000;
const RATE_WINDOW_SECONDS = 10;
const MS_DECIMALS = 1_000;

interface CachedStatus {
  readonly status: OverviewReconciliationStatus;
  readonly checkedAt: number;
}

/** Live figures of the back-office overview (spec 004): rates, split, p99, levels, health. */
export class OverviewService {
  private cached: CachedStatus | undefined;
  private refreshing: Promise<CachedStatus> | undefined;

  constructor(
    private readonly repository: OverviewRepository,
    private readonly reconciliation: ReconciliationService,
    private readonly now: () => number = Date.now,
  ) {}

  async overview(): Promise<Overview> {
    const [row, reconciliation] = await Promise.all([
      this.repository.read(),
      this.reconciliationStatus(),
    ]);
    const playersByLevel: Record<string, number> = {};
    for (const level of RISK_LEVELS) playersByLevel[level] = row.levels[level] ?? 0;
    return {
      requestsPerSecond: row.last_10s / RATE_WINDOW_SECONDS,
      acceptedLastMinute: row.accepted,
      rejectedLastMinute: row.rejected,
      rejectionsByReason: row.rejections,
      p99Ms: Math.round(row.p99_ms * MS_DECIMALS) / MS_DECIMALS,
      playersByLevel,
      reconciliationStatus: reconciliation,
      deadLetterCount: row.dead_letters,
      activeRuleSetVersion: row.active_version,
      instances: row.instances,
    };
  }

  /** Last reconciliation verdict, refreshed at most every 30 s by one caller at a time. */
  private async reconciliationStatus(): Promise<OverviewReconciliationStatus> {
    const cached = this.cached;
    if (cached && this.now() - cached.checkedAt < RECONCILIATION_REFRESH_MS) return cached.status;
    this.refreshing ??= this.refresh().finally(() => {
      this.refreshing = undefined;
    });
    return (await this.refreshing).status;
  }

  private async refresh(): Promise<CachedStatus> {
    let status: OverviewReconciliationStatus;
    try {
      status = (await this.reconciliation.reconcile()).status;
    } catch {
      // Not knowing is shown as such; the overview itself must still answer.
      status = 'UNKNOWN';
    }
    this.cached = { status, checkedAt: this.now() };
    return this.cached;
  }
}
