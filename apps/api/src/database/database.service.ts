import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

/** Port used by the readiness check, so tests can replace the real database. */
export interface DatabaseProbe {
  isReachable(): Promise<boolean>;
}

/** Injection token for {@link DatabaseProbe}. */
export const DATABASE_PROBE = Symbol('DATABASE_PROBE');

/** Prefix of `application_name` on every connection of an API replica (back-office overview counts them). */
export const INSTANCE_APPLICATION_PREFIX = 'gannar-api:';

/** Random id of this process, so each replica's connections are told apart in `pg_stat_activity`. */
const INSTANCE_ID = randomBytes(6).toString('hex');

/** Owns the PostgreSQL connection pool (one per replica) and closes it on shutdown. */
@Injectable()
export class DatabaseService implements DatabaseProbe, OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool({
      connectionString: config.databaseUrl,
      max: config.databasePoolMax,
      application_name: `${INSTANCE_APPLICATION_PREFIX}${INSTANCE_ID}`,
    });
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
