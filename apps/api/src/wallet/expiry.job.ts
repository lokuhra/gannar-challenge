import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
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
/** Pause after a full batch, so the reserves queued on its rows run before the next one (D159). */
export const EXPIRY_PAUSE_MS = 20;
/** A session holding the expirer lock and idle this long is a hung replica: PostgreSQL ends it. */
const LOCK_IDLE_TIMEOUT_MS = 10_000;
/** Batches per run at most: one run drains up to 2,000 holds, then yields to the next tick. */
const EXPIRY_MAX_BATCHES = 80;
/** Parked events not applicable after 24 h move to dead letters (spec 003 "Out of order"). */
const INBOX_MAX_AGE_SECONDS = 24 * 60 * 60;

/** What one run of the job did. */
export interface ExpiryRun {
  readonly expiredHolds: number;
  readonly expiredInboxEvents: number;
}

/** How the job paces itself; replaced only by tests. */
export interface ExpiryTiming {
  readonly sleep: (milliseconds: number) => Promise<void>;
  readonly lockIdleTimeoutMs: number;
}

/** Injection token of the optional {@link ExpiryTiming} override; the application provides none. */
export const EXPIRY_TIMING = Symbol('EXPIRY_TIMING');

const DEFAULT_TIMING: ExpiryTiming = {
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  lockIdleTimeoutMs: LOCK_IDLE_TIMEOUT_MS,
};

/**
 * Expiry job (spec 003 CA-10). Every replica ticks, one at a time expires (advisory try-lock,
 * D159). `FOR UPDATE SKIP LOCKED` in the SQL still releases each hold exactly once even if two
 * runs overlapped.
 */
@Injectable()
export class ExpiryJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  private readonly timing: ExpiryTiming;

  constructor(
    @Inject(ExpiryRepository) private readonly repository: ExpiryRepository,
    @Optional() @Inject(EXPIRY_TIMING) timing?: Partial<ExpiryTiming>,
  ) {
    this.timing = { ...DEFAULT_TIMING, ...timing };
  }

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
   * One pass, as the only expirer: expired holds in short transactions, with a pause between them,
   * until a batch comes back short (or the per-run bound is reached), then a batch of stale parked
   * events. Does nothing while another replica is expiring.
   */
  async runOnce(): Promise<ExpiryRun> {
    const run = await this.repository.runAsExpirer(
      this.timing.lockIdleTimeoutMs,
      async (batches) => {
        let expiredHolds = 0;
        for (let batch = 0; batch < EXPIRY_MAX_BATCHES; batch += 1) {
          const expired = await batches.expireHolds(EXPIRY_BATCH_SIZE);
          expiredHolds += expired;
          if (expired < EXPIRY_BATCH_SIZE) break;
          await this.timing.sleep(EXPIRY_PAUSE_MS);
        }
        const expiredInboxEvents = await batches.expireInbox(
          INBOX_MAX_AGE_SECONDS,
          EXPIRY_BATCH_SIZE,
        );
        return { expiredHolds, expiredInboxEvents };
      },
    );
    return run ?? { expiredHolds: 0, expiredInboxEvents: 0 };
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
