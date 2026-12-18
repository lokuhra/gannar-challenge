import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

/** Port used by the readiness check, so tests can replace the real database. */
export interface DatabaseProbe {
  isReachable(): Promise<boolean>;
}

/** Injection token for {@link DatabaseProbe}. */
export const DATABASE_PROBE = Symbol('DATABASE_PROBE');

/** Owns the PostgreSQL connection pool (one per replica) and closes it on shutdown. */
@Injectable()
export class DatabaseService implements DatabaseProbe, OnApplicationShutdown {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: config.databasePoolMax });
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
