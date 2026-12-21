import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Pool, type PoolConfig } from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

/** Port used by the readiness check, so tests can replace the real database. */
export interface DatabaseProbe {
  isReachable(): Promise<boolean>;
}

/** Injection token for {@link DatabaseProbe}. */
export const DATABASE_PROBE = Symbol('DATABASE_PROBE');

/** Prefix of `application_name` on every connection of an API replica (back-office overview counts them). */
export const INSTANCE_APPLICATION_PREFIX = 'gannar-api:';

/** How long a request waits for a pool client before the failure is answered 503. */
const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * TCP keepalive on every pool connection (D187). The player pool never closes an idle connection, so
 * a half-open one (network drop without FIN) must be found by the OS probe and not by a request.
 */
const KEEPALIVE_OPTIONS = { keepAlive: true, keepAliveInitialDelayMillis: 10_000 } as const;

/** Random id of this process, so each replica's connections are told apart in `pg_stat_activity`. */
const INSTANCE_ID = randomBytes(6).toString('hex');

/** `application_name` of the back-office pool: not matched by {@link INSTANCE_APPLICATION_PREFIX}. */
export const BACKOFFICE_APPLICATION_PREFIX = 'gannar-api-bo:';

/** Options of the player pool, built in one place so a test can read them. */
export function playerPoolOptions(config: AppConfig): PoolConfig {
  return {
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
    // A caller that cannot get a client in time fails (answered 503) instead of hanging.
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    // Never closed for being idle (T173): a new backend starts with empty caches and compiles the
    // money functions again, so a lull must not leave the next burst cold.
    idleTimeoutMillis: 0,
    ...KEEPALIVE_OPTIONS,
    application_name: `${INSTANCE_APPLICATION_PREFIX}${INSTANCE_ID}`,
  };
}

/** Options of the back-office pool. */
export function backofficePoolOptions(config: AppConfig): PoolConfig {
  return {
    connectionString: config.backofficeDatabaseUrl,
    max: config.backofficeDatabasePoolMax,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    ...KEEPALIVE_OPTIONS,
    application_name: `${BACKOFFICE_APPLICATION_PREFIX}${INSTANCE_ID}`,
  };
}

/** Owns the PostgreSQL connection pool (one per replica) and closes it on shutdown. */
@Injectable()
export class DatabaseService implements DatabaseProbe, OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool(playerPoolOptions(config));
    // A terminated idle connection (database restart, 57P01) emits `error` on the pool; unhandled it
    // would crash the process. The pool discards the dead client and reconnects on demand.
    this.pool.on('error', () => undefined);
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Pool of the back office (T66, D144): connects as `gannar_backoffice`, which reads what the screens
 * show and writes only rules, overrides and operator data. It is separate from the player pool, so
 * operators never queue behind bets and a flaw in the operator API cannot touch money.
 */
@Injectable()
export class BackofficeDatabaseService implements OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool(backofficePoolOptions(config));
    this.pool.on('error', () => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
