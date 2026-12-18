import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { RuleSetSchema } from 'contracts';
import type { Notification, Pool, PoolClient } from 'pg';
import { DatabaseUnavailableError } from '../http/database-unavailable';
import type { ActiveRuleSet, RuleSetSource } from '../wallet/rule-set.source';

/** spec 002: every replica re-checks the active version at least every 5 s (NOTIFY fallback). */
export const RULE_SET_POLL_INTERVAL_MS = 5_000;
/** Pause before re-opening a lost LISTEN connection; the poll covers the gap. */
const RECONNECT_DELAY_MS = 1_000;
/** Channel of the `rule_sets_notify` trigger (migration 400); the payload is the new version. */
export const RULE_SET_CHANNEL = 'rule_set_published';

export interface RuleSetCacheOptions {
  readonly pollIntervalMs?: number;
  /** False runs on the poll alone (tests of the fallback). */
  readonly isListening?: boolean;
  readonly reconnectDelayMs?: number;
}

interface RuleSetRow {
  version: number;
  rules: unknown;
}

/**
 * The active rule set held in memory by each API replica (spec 002 "Runtime editing", D109).
 * The reserve hot path reads it without a query. A new version arrives by `LISTEN/NOTIFY` within
 * milliseconds, and by a 5 s poll when the listener is down; a lost listener reconnects and catches
 * up. The cache only moves forward: an older version never replaces a newer one. Being a few
 * seconds stale is safe: the decision stores the version it used and `wallet_reserve` applies the
 * limits of exactly that version, so a request never mixes two versions.
 */
export class RuleSetCache implements RuleSetSource, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RuleSetCache.name);
  private readonly pollIntervalMs: number;
  private readonly isListenerEnabled: boolean;
  private readonly reconnectDelayMs: number;
  private cached: ActiveRuleSet | undefined;
  private listener: PoolClient | undefined;
  private pollTimer: NodeJS.Timeout | undefined;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  private isRerunQueued = false;
  private isStopped = true;

  constructor(
    private readonly pool: Pool,
    options: RuleSetCacheOptions = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? RULE_SET_POLL_INTERVAL_MS;
    this.isListenerEnabled = options.isListening ?? true;
    this.reconnectDelayMs = options.reconnectDelayMs ?? RECONNECT_DELAY_MS;
  }

  /** Version held in memory, or undefined before the first load. */
  get version(): number | undefined {
    return this.cached?.version;
  }

  /** True while the LISTEN connection is open. */
  get isListening(): boolean {
    return this.listener !== undefined;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  /** Loads the active version, opens the listener and starts the poll. Never throws. */
  async start(): Promise<void> {
    this.isStopped = false;
    this.pollTimer = setInterval(() => void this.refresh(), this.pollIntervalMs);
    this.pollTimer.unref();
    await this.refresh();
    if (this.isListenerEnabled) await this.connectListener();
  }

  /** Stops the poll and closes the listener connection (it is destroyed, not returned to the pool). */
  async stop(): Promise<void> {
    this.isStopped = true;
    clearInterval(this.pollTimer);
    clearTimeout(this.reconnectTimer);
    this.dropListener();
    await this.inFlight;
  }

  async current(): Promise<ActiveRuleSet> {
    if (this.cached) return this.cached;
    await this.refresh();
    const loaded = this.loaded();
    if (!loaded) throw new DatabaseUnavailableError('no rule set available (database unreachable)');
    return loaded;
  }

  /** The cached set, read through a call: `refresh` changes it across an await. */
  private loaded(): ActiveRuleSet | undefined {
    return this.cached;
  }

  /** Takes a version this replica just published, so its next request uses it without a query. */
  accept(ruleSet: ActiveRuleSet): void {
    if (this.cached && ruleSet.version <= this.cached.version) return;
    this.cached = ruleSet;
  }

  /**
   * Reads the newest version if it is newer than the cached one. Calls during a read queue one more
   * read, so a NOTIFY that arrives while an older read is running is never lost. Never throws:
   * on failure the cached version stays and the next poll retries.
   */
  refresh(): Promise<void> {
    if (this.inFlight) {
      this.isRerunQueued = true;
      return this.inFlight;
    }
    this.inFlight = this.loadNewer()
      .catch((error: unknown) => {
        this.logger.warn({ message: 'rule set refresh failed', error: String(error) });
      })
      .finally(() => {
        this.inFlight = undefined;
        if (this.isRerunQueued) {
          this.isRerunQueued = false;
          void this.refresh();
        }
      });
    return this.inFlight;
  }

  private async loadNewer(): Promise<void> {
    const { rows } = await this.pool.query<RuleSetRow>(
      'SELECT version, rules FROM rule_sets WHERE version > $1 ORDER BY version DESC LIMIT 1',
      [this.cached?.version ?? 0],
    );
    const row = rows[0];
    if (!row) return;
    const previous = this.cached?.version;
    this.accept({ version: row.version, rules: RuleSetSchema.parse(row.rules) });
    if (previous !== this.cached?.version) {
      this.logger.log({
        message: 'rule set loaded',
        version: row.version,
        previous: previous ?? null,
      });
    }
  }

  private async connectListener(): Promise<void> {
    if (this.isStopped || this.listener) return;
    let client: PoolClient;
    try {
      client = await this.pool.connect();
    } catch (error) {
      this.onListenerLost(error);
      return;
    }
    client.on('notification', (message: Notification) => {
      this.onNotification(message);
    });
    // Kept after the client is dropped: a late error from a dead connection must not crash the process.
    client.on('error', (error: Error) => {
      if (this.listener === client) this.onListenerLost(error);
    });
    client.on('end', () => {
      if (this.listener === client) this.onListenerLost(new Error('listener connection ended'));
    });
    try {
      await client.query(`LISTEN ${RULE_SET_CHANNEL}`);
    } catch (error) {
      client.release(true);
      this.onListenerLost(error);
      return;
    }
    if (this.hasStopped()) {
      // stop() ran while LISTEN was in flight: this connection must not outlive the cache.
      client.release(true);
      return;
    }
    this.listener = client;
    // Versions published while the listener was down are not re-announced: catch up now.
    await this.refresh();
  }

  /** Read through a call: `stop()` can flip the flag across an await. */
  private hasStopped(): boolean {
    return this.isStopped;
  }

  private onNotification(message: Notification): void {
    if (message.channel !== RULE_SET_CHANNEL) return;
    const announced = Number(message.payload);
    if (this.cached && Number.isInteger(announced) && announced <= this.cached.version) return;
    void this.refresh();
  }

  private onListenerLost(error: unknown): void {
    this.dropListener();
    if (this.isStopped) return;
    this.logger.warn({
      message: 'rule set listener lost; polling until it reconnects',
      error: String(error),
    });
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connectListener(), this.reconnectDelayMs);
    this.reconnectTimer.unref();
  }

  /** Destroys the listener connection (release(true)), so its LISTEN cannot outlive the cache. */
  private dropListener(): void {
    const client = this.listener;
    this.listener = undefined;
    if (!client) return;
    client.removeAllListeners('notification');
    client.release(true);
  }
}
