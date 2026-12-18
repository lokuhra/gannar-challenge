import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { RiskService } from './risk.service';

/** How often each replica looks for risk events nobody applied. */
const SWEEP_INTERVAL_MS = 2_000;
/**
 * An event younger than this is left to its inline update (it is applied within milliseconds after
 * the money commit); only the ones older, from a process that died or an update that kept failing
 * (D121), are swept.
 */
const MIN_AGE_MS = 3_000;
/** Passes per tick at most, so a backlog after an outage drains without monopolising the pool. */
const MAX_PASSES = 50;
const PASS_SIZE = 100;

/**
 * Applies the `risk_outbox` events the inline update did not (T56, D145). Every replica runs it;
 * claiming an event deletes it in the transaction that updates the counters, so replicas share the
 * work and an event counts once. It also runs once at startup: a crashed replica's events are
 * applied as soon as any replica is back.
 */
@Injectable()
export class RiskOutboxJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RiskOutboxJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(@Inject(RiskService) private readonly risk: RiskService) {}

  onApplicationBootstrap(): void {
    this.tick();
    this.timer = setInterval(() => {
      this.tick();
    }, SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** One sweep: passes of up to {@link PASS_SIZE} events until one comes back short. */
  async runOnce(): Promise<number> {
    let applied = 0;
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      const done = await this.risk.drainOutbox(MIN_AGE_MS, PASS_SIZE);
      applied += done;
      if (done < PASS_SIZE) break;
    }
    return applied;
  }

  private tick(): void {
    if (this.running) return;
    this.running = this.runOnce()
      .then((applied) => {
        if (applied > 0)
          this.logger.log({ message: 'risk events applied by the sweeper', applied });
      })
      .catch((error: unknown) => {
        this.logger.error({ message: 'risk outbox sweep failed', error: String(error) });
      })
      .finally(() => {
        this.running = undefined;
      });
  }
}
