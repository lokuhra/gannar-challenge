import { randomBytes } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig, type AppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { DatabaseService } from '../../src/database/database.service';
import { startApp } from '../../src/start-app';
import { warmUp } from '../../src/warmup/warm-up';
import { useTestDatabase } from '../db/test-database';

// T173: a replica is warm before it listens. It connects as the limited API role, so a statement of
// the warm-up the role may not run fails here.
const db = useTestDatabase();
const ROLE = `gannar_t_warm_${randomBytes(4).toString('hex')}`;
const PASSWORD = randomBytes(16).toString('hex');
const POOL_MAX = 8;
/** Longer than the 10 s after which `pg-pool` closes an idle connection by default. */
const PAST_DEFAULT_IDLE_MS = 11_000;

let app: NestFastifyApplication;
let pool: Pool;
let rowsBefore: Record<string, number>;
let connectionsWhenListening = 0;

async function rowCounts(): Promise<Record<string, number>> {
  const { rows } = await db.pool.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  const counts: Record<string, number> = {};
  for (const { name } of rows) {
    const result = await db.pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM "${name}"`,
    );
    counts[name] = Number(result.rows[0]?.total);
  }
  return counts;
}

async function buildApp(): Promise<{ app: NestFastifyApplication; config: AppConfig }> {
  const url = new URL(db.url);
  url.username = ROLE;
  url.password = PASSWORD;
  const config: AppConfig = {
    ...loadAppConfig({
      DATABASE_URL: url.toString(),
      DB_POOL_MAX: String(POOL_MAX),
      LOG_LEVEL: 'silent',
    }),
    host: '127.0.0.1',
    port: 0,
  };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const built = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(), {
    logger: false,
  });
  configureApp(built);
  return { app: built, config };
}

beforeAll(async () => {
  await db.pool.query('SELECT provision_app_login($1, $2)', [ROLE, PASSWORD]);
  rowsBefore = await rowCounts();
  const built = await buildApp();
  app = built.app;
  pool = app.get(DatabaseService).pool;
  app.getHttpServer().once('listening', () => {
    connectionsWhenListening = pool.totalCount;
  });
  await startApp(app, built.config);
}, 60_000);

afterAll(async () => {
  await app.close();
  await db.pool.query(`DROP OWNED BY "${ROLE}"`);
  await db.pool.query(`DROP ROLE "${ROLE}"`);
});

describe('startup warm-up (spec 005 CA-8)', () => {
  it('has opened the whole pool when the replica starts to listen', () => {
    expect(connectionsWhenListening).toBe(POOL_MAX);
  });

  it('runs a reserve dry run on every connection but the LISTEN one, and writes nothing', async () => {
    const report = await warmUp(app);
    expect(report).toMatchObject({ dryRuns: POOL_MAX - 1, failures: 0 });
    expect(await rowCounts()).toEqual(rowsBefore);
  });

  it(
    'keeps the warm connections open through a quiet period',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, PAST_DEFAULT_IDLE_MS));
      expect(pool.totalCount).toBe(POOL_MAX);
    },
    PAST_DEFAULT_IDLE_MS * 2,
  );

  it('reports failures without throwing when the database refuses the warm-up', async () => {
    const built = await buildApp();
    await built.app.init();
    await db.pool.query(`REVOKE EXECUTE ON FUNCTION wallet_reserve(jsonb) FROM gannar_app`);
    try {
      const report = await warmUp(built.app);
      expect(report).toMatchObject({ dryRuns: 0, failures: POOL_MAX - 1 });
    } finally {
      await db.pool.query(`GRANT EXECUTE ON FUNCTION wallet_reserve(jsonb) TO gannar_app`);
      await built.app.close();
    }
  });
});

describe('startup warm-up error path (D187)', () => {
  it('destroys a client that fails between BEGIN and ROLLBACK and still starts', async () => {
    const built = await buildApp();
    await built.app.init();
    const builtPool = built.app.get(DatabaseService).pool;
    const connect = builtPool.connect.bind(builtPool) as (
      ...args: unknown[]
    ) => Promise<PoolClient>;
    const queries: string[][] = [];
    const releases: unknown[] = [];
    // Records, per client, its statements and how it was released.
    (builtPool as { connect: unknown }).connect = async (...args: unknown[]) => {
      const client = await connect(...args);
      const log: string[] = [];
      queries.push(log);
      const query = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
      (client as { query: unknown }).query = (...a: unknown[]) => {
        const first = a[0];
        log.push(typeof first === 'string' ? first : 'other');
        return query(...a);
      };
      const release = client.release.bind(client);
      (client as { release: unknown }).release = (destroy?: boolean | Error) => {
        releases.push(destroy);
        release(destroy);
      };
      return client;
    };
    await db.pool.query(`REVOKE EXECUTE ON FUNCTION wallet_reserve(jsonb) FROM gannar_app`);
    try {
      const report = await warmUp(built.app);
      expect(report).toMatchObject({ dryRuns: 0, failures: POOL_MAX - 1 });
      const failed = queries.filter((log) => log.includes('BEGIN'));
      expect(failed).toHaveLength(POOL_MAX - 1);
      for (const log of failed) expect(log).not.toContain('ROLLBACK');
      // Every failed client is destroyed, none goes back to the pool inside its transaction.
      expect(releases).toHaveLength(POOL_MAX - 1);
      expect(releases.every((destroy) => destroy === true)).toBe(true);
      expect(builtPool.idleCount).toBe(0);
    } finally {
      await db.pool.query(`GRANT EXECUTE ON FUNCTION wallet_reserve(jsonb) TO gannar_app`);
      await built.app.close();
    }
  });
});
