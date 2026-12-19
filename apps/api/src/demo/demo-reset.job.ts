import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { OverrideService } from '../risk/override.service';
import { RulesService, type RuleActor } from '../rules/rules.service';
import { baselineKeepingActive } from './baseline-rules';

/** The version every reset restores: the rule set the first migration seeded (immutable). */
const BASELINE_VERSION = 1;
/** Actor written in the audit trail of every change the job makes. */
export const DEMO_RESET_ACTOR = 'demo-reset';
const ACTOR: RuleActor = { username: DEMO_RESET_ACTOR, role: 'operator' };
const RULES_REASON = 'Demo reset: the baseline rule set is restored';
const OVERRIDE_REASON = 'Demo reset: operator overrides are cleared';
/** Arbitrary key of the advisory lock that lets one replica reset at a time. */
const LOCK_KEY = 4_071_218;
const MS_PER_SECOND = 1_000;
const NO_CHANGE_ISSUE = 'No change from the active version';
/** Rows are purged only this long after their expiry, so a revoked token never outlives its revocation. */
const PURGE_GRACE = '1 day';

/** What one run of the job did. */
export interface DemoResetRun {
  readonly isRuleSetRestored: boolean;
  readonly clearedOverrides: number;
  /** Another replica held the lock: nothing was done here. */
  readonly isSkipped: boolean;
}

/**
 * Demo reset (T40a item 8, D126; security review H2). The public demo operator can publish global
 * rules and set player overrides, so on a public deployment a visitor could lock everyone out for
 * good. When `DEMO_RESET_INTERVAL` is set (production sets it to 3600 s), every replica runs this
 * job on that interval: it publishes the baseline rule set (version 1) as a new version when the
 * active rules differ, keeping the active K (it cannot change at runtime) and the active event
 * cap where lowering it is refused (F1, `baselineKeepingActive`), and clears every operator override. Both go through the normal services,
 * so they are validated and audited (`rule_audit`, actor `demo-reset`, plus the level history); a
 * run that finds nothing to change writes nothing. A session advisory lock keeps two replicas from
 * resetting at once. The same run purges sessions and revoked tokens expired for over a day (S7, D157). Player balances and the money ledger are never touched.
 */
@Injectable()
export class DemoResetJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DemoResetJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(RulesService) private readonly rules: RulesService,
    @Inject(OverrideService) private readonly overrides: OverrideService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.demoResetIntervalSeconds;
    if (seconds === null) return;
    this.timer = setInterval(() => {
      this.tick();
    }, seconds * MS_PER_SECOND);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  async runOnce(): Promise<DemoResetRun> {
    const client = await this.database.pool.connect();
    try {
      const lock = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [LOCK_KEY],
      );
      if (lock.rows[0]?.locked !== true) {
        return { isRuleSetRestored: false, clearedOverrides: 0, isSkipped: true };
      }
      try {
        const isRuleSetRestored = await this.restoreBaselineRules();
        const clearedOverrides = await this.clearOverrides();
        await this.purgeExpired();
        return { isRuleSetRestored, clearedOverrides, isSkipped: false };
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
      }
    } finally {
      client.release();
    }
  }

  private async restoreBaselineRules(): Promise<boolean> {
    const baseline = await this.rules.version(BASELINE_VERSION);
    if (!baseline) {
      this.logger.error({ message: 'demo reset: baseline rule set is missing' });
      return false;
    }
    const active = await this.rules.active();
    const outcome = await this.rules.publish({
      actor: ACTOR,
      baseVersion: active.version,
      rules: baselineKeepingActive(baseline.rules, active.rules),
      reason: RULES_REASON,
    });
    if (outcome.kind === 'PUBLISHED') return true;
    const isUnchanged =
      outcome.kind === 'INVALID' && outcome.issues.every((item) => item.issue === NO_CHANGE_ISSUE);
    if (!isUnchanged) {
      // A concurrent publication, or a baseline the validation refuses against the active rules.
      this.logger.warn({ message: 'demo reset: baseline rules not restored', outcome });
    }
    return false;
  }

  private async clearOverrides(): Promise<number> {
    const { rows } = await this.database.pool.query<{ player_id: string }>(
      'SELECT player_id FROM player_risk WHERE override_level IS NOT NULL ORDER BY player_id',
    );
    let cleared = 0;
    for (const row of rows) {
      const outcome = await this.overrides.setOverride({
        actor: ACTOR,
        playerId: row.player_id,
        level: null,
        reason: OVERRIDE_REASON,
      });
      if (outcome.kind === 'APPLIED') cleared += 1;
    }
    return cleared;
  }

  /**
   * S7: drops operator sessions and revoked player tokens whose expiry is more than a day old. Only
   * rows past expiry plus the grace day go, so a revoked token stays revoked until it would have
   * expired. It runs here, never in a request path.
   */
  private async purgeExpired(): Promise<void> {
    const sessions = await this.database.pool.query(
      `DELETE FROM sessions WHERE expires_at < now() - interval '${PURGE_GRACE}'`,
    );
    const tokens = await this.database.pool.query(
      `DELETE FROM player_revoked_tokens WHERE expires_at < now() - interval '${PURGE_GRACE}'`,
    );
    const purged = (sessions.rowCount ?? 0) + (tokens.rowCount ?? 0);
    if (purged > 0) {
      this.logger.log({
        message: 'demo reset: expired sessions purged',
        sessions: sessions.rowCount,
        revokedTokens: tokens.rowCount,
      });
    }
  }

  /** Starts a run unless the previous one is still going. */
  private tick(): void {
    if (this.running) return;
    this.running = this.runOnce()
      .then((run) => {
        if (run.isRuleSetRestored || run.clearedOverrides > 0) this.logger.log(run);
      })
      .catch((error: unknown) => {
        this.logger.error({ message: 'demo reset failed', error: String(error) });
      })
      .finally(() => {
        this.running = undefined;
      });
  }
}
