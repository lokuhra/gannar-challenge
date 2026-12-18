import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ExpiryRepository } from './expiry.repository';

/** How often each replica looks for expired holds; well under HOLD_TTL (120 s, spec 003). */
const EXPIRY_INTERVAL_MS = 5_000;
/**
 * Bets expired per transaction. One batch holds the row locks of its bets' wallets and of their
 * event-liability rows until it commits, and reserves on those wallets and events wait for it: at
 * 500 a batch held up to 500 wallets and every event row for 320 ms on average (max 0.9 s) and drove the
 * reserve p99 to 0.8-1.1 s under 1,000 req/s (T18, D118). Small batches keep each hold short.
 */
export const EXPIRY_BATCH_SIZE = 25;
/** Batches per run at most: one run drains up to 2,000 holds, then yields to the next tick. */
const EXPIRY_MAX_BATCHES = 80;
/** Parked events not applicable after 24 h move to dead letters (spec 003 "Out of order"). */
const INBOX_MAX_AGE_SECONDS = 24 * 60 * 60;

/** What one run of the job did. */
export interface ExpiryRun {
  readonly expiredHolds: number;
  readonly expiredInboxEvents: number;
}

/**
 * Expiry job (spec 003 CA-10). Every replica runs it; `FOR UPDATE SKIP LOCKED` in the SQL makes
 * concurrent runs share the work instead of repeating it, so a hold is released exactly once.
 */
@Injectable()
export class ExpiryJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(@Inject(ExpiryRepository) private readonly repository: ExpiryRepository) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.tick();
    }, EXPIRY_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /**
   * One pass: expired holds in short transactions until a batch comes back short (or the per-run
   * bound is reached), then a batch of stale parked events.
   */
  async runOnce(): Promise<ExpiryRun> {
    let expiredHolds = 0;
    for (let batch = 0; batch < EXPIRY_MAX_BATCHES; batch += 1) {
      const expired = await this.repository.expireHolds(EXPIRY_BATCH_SIZE);
      expiredHolds += expired;
      if (expired < EXPIRY_BATCH_SIZE) break;
    }
    const expiredInboxEvents = await this.repository.expireInbox(
      INBOX_MAX_AGE_SECONDS,
      EXPIRY_BATCH_SIZE,
    );
    return { expiredHolds, expiredInboxEvents };
  }

  /** Starts a run unless the previous one is still going (no overlap within a replica). */
  private tick(): void {
    if (this.running) return;
    this.running = this.runOnce()
      .then((run) => {
        if (run.expiredHolds + run.expiredInboxEvents > 0) this.logger.log(run);
      })
      .catch((error: unknown) => {
        this.logger.error({ message: 'expiry run failed', error: String(error) });
      })
      .finally(() => {
        this.running = undefined;
      });
  }
}
