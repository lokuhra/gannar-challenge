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
/** Bets expired per transaction: keeps each run's locks short. */
const EXPIRY_BATCH_SIZE = 500;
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

  /** One pass: a batch of expired holds, then a batch of stale parked events. */
  async runOnce(): Promise<ExpiryRun> {
    const expiredHolds = await this.repository.expireHolds(EXPIRY_BATCH_SIZE);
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
