import { randomBytes } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReconciliationService } from '../../src/reconciliation/reconciliation.service';
import { call, DEMO_OPERATOR, login } from '../backoffice/backoffice-helpers';
import { postWallet, startApi } from '../idempotency/http-app';
import { ruleSetWith } from '../rules/rule-set-fixtures';
import { reserveRequest } from '../wallet/reserve-helpers';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { createPlayer } from './fixtures';
import { createTestPool, useTestDatabase } from './test-database';

// T66: the back office connects as its own least-privilege role. It reads what the screens show,
// writes only rules, overrides and operator data, and can neither write money tables nor call the
// money functions. The player path keeps `gannar_app`. Role names are cluster-wide, so they are
// unique per run.
const db = useTestDatabase();
useReconciliation(db);
const suffix = randomBytes(4).toString('hex');
const APP_ROLE = `gannar_t_app_${suffix}`;
const BO_ROLE = `gannar_t_bo_${suffix}`;
const APP_PASSWORD = randomBytes(16).toString('hex');
const BO_PASSWORD = randomBytes(16).toString('hex');
const PLAYER = 'bo-role-1';
let app: NestFastifyApplication;
let boUrl = '';

function urlFor(user: string, password: string): string {
  const url = new URL(db.url);
  url.username = user;
  url.password = password;
  return url.toString();
}

beforeAll(async () => {
  await db.pool.query('SELECT provision_app_login($1, $2)', [APP_ROLE, APP_PASSWORD]);
  await db.pool.query('SELECT provision_backoffice_login($1, $2)', [BO_ROLE, BO_PASSWORD]);
  boUrl = urlFor(BO_ROLE, BO_PASSWORD);
  await createPlayer(db.pool, PLAYER);
  app = await startApi(urlFor(APP_ROLE, APP_PASSWORD), { BACKOFFICE_DATABASE_URL: boUrl });
}, 60_000);

afterAll(async () => {
  await app.close();
  for (const role of [APP_ROLE, BO_ROLE]) {
    await db.pool.query(`DROP OWNED BY "${role}"`);
    await db.pool.query(`DROP ROLE "${role}"`);
  }
});

const FORBIDDEN: readonly (readonly [string, string])[] = [
  ['UPDATE a wallet', `UPDATE wallets SET balance = balance + 1 WHERE player_id = '${PLAYER}'`],
  ['INSERT into a wallet', "INSERT INTO wallets (player_id, currency) VALUES ('x', 'USD')"],
  ['INSERT into the ledger', 'INSERT INTO ledger DEFAULT VALUES'],
  ['UPDATE a bet', 'UPDATE bets SET state = state'],
  ['INSERT a bet', 'INSERT INTO bets DEFAULT VALUES'],
  ['INSERT an operation', 'INSERT INTO operations DEFAULT VALUES'],
  ['UPDATE an operation', 'UPDATE operations SET response = response'],
  ['write event liability', 'UPDATE event_liability SET used = used'],
  ['write a decision', 'INSERT INTO decisions DEFAULT VALUES'],
  ['call wallet_reserve', "SELECT wallet_reserve('{}'::jsonb)"],
  ['call wallet_debit', "SELECT wallet_debit('{}'::jsonb, 'h')"],
  ['call wallet_settle', "SELECT wallet_settle('{}'::jsonb, 'h')"],
  ['call wallet_cancel', "SELECT wallet_cancel('{}'::jsonb, 'h')"],
  ['call wallet_expire_holds', 'SELECT wallet_expire_holds(1)'],
  ['DROP a table', 'DROP TABLE wallets'],
  ['TRUNCATE', 'TRUNCATE sessions'],
  ['provision a login', "SELECT provision_app_login('intruder', 'a-long-enough-password')"],
  [
    'provision a back-office login',
    "SELECT provision_backoffice_login('intruder', 'a-long-enough-password')",
  ],
  ['write the migrations table', 'DELETE FROM pgmigrations'],
];

describe('the back-office role', () => {
  it('is not a superuser, owns nothing and is not a member of the player group', async () => {
    const { rows } = await db.pool.query<{ rolsuper: boolean; rolcreaterole: boolean }>(
      'SELECT rolsuper, rolcreaterole FROM pg_roles WHERE rolname = $1',
      [BO_ROLE],
    );
    expect(rows).toEqual([{ rolsuper: false, rolcreaterole: false }]);
    const groups = await db.pool.query<{ rolname: string }>(
      `SELECT g.rolname FROM pg_auth_members m
       JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
       WHERE u.rolname = $1 ORDER BY 1`,
      [BO_ROLE],
    );
    expect(groups.rows.map((row) => row.rolname)).not.toContain('gannar_app');
  });

  it.each(FORBIDDEN)('cannot %s', async (_name, statement) => {
    const pool = createTestPool(boUrl, 1);
    try {
      await expect(pool.query(statement)).rejects.toMatchObject({ code: '42501' });
    } finally {
      await pool.end();
    }
  });

  it('reads what the screens show', async () => {
    const pool = createTestPool(boUrl, 1);
    try {
      for (const table of [
        'players',
        'wallets',
        'bets',
        'ledger',
        'decisions',
        'player_risk',
        'player_level_history',
        'rule_sets',
        'rule_audit',
        'dead_letters',
        'operators',
      ]) {
        await expect(pool.query(`SELECT count(*) FROM ${table}`)).resolves.toBeDefined();
      }
    } finally {
      await pool.end();
    }
  });
});

describe('the whole product with two roles', () => {
  it('serves a bet on the player pool and the back office on its own pool', async () => {
    const reserved = await postWallet(app, 'reserve', reserveRequest({ playerId: PLAYER }));
    expect(reserved.status).toBe(200);

    const wrong = await call(app, 'POST', '/v1/backoffice/auth/login', {
      body: { username: DEMO_OPERATOR.username, password: 'not-the-password' },
    });
    expect(wrong.status).toBe(401); // the throttle row of the failed attempt is written by the role
    const operator = await login(app, DEMO_OPERATOR);
    const published = await call(app, 'POST', '/v1/backoffice/rules', {
      cookie: operator,
      body: {
        baseVersion: 1,
        rules: ruleSetWith((rules) => {
          rules.limits.maxStake.base = '400.00';
        }),
        reason: 'Lower the max stake for the weekend',
      },
    });
    expect(published.status).toBe(201);
    const overridden = await call(app, 'PUT', `/v1/backoffice/players/${PLAYER}/level-override`, {
      cookie: operator,
      body: { level: 'HIGH', reason: 'Suspected arbitrage ring' },
    });
    expect(overridden.status).toBe(200);
    for (const url of [
      '/v1/backoffice/auth/me',
      '/v1/backoffice/overview',
      '/v1/backoffice/players',
      `/v1/backoffice/players/${PLAYER}`,
      '/v1/backoffice/decisions',
      '/v1/backoffice/rules/active',
      '/v1/backoffice/rules/history',
      '/v1/backoffice/rules/1',
      '/v1/backoffice/reconciliation',
      '/v1/backoffice/dead-letters',
    ]) {
      const answer = await call(app, 'GET', url, { cookie: operator });
      expect(answer.status, `${url}: ${JSON.stringify(answer.body)}`).toBe(200);
    }
    const logout = await call(app, 'POST', '/v1/backoffice/auth/logout', { cookie: operator });
    expect(logout.status).toBe(204);
  });

  it('the back office connections really use the back-office role', async () => {
    const { rows } = await db.pool.query<{ usename: string; application_name: string }>(
      `SELECT DISTINCT usename, application_name FROM pg_stat_activity
       WHERE datname = current_database() AND usename IN ($1, $2)`,
      [APP_ROLE, BO_ROLE],
    );
    const byRole = new Map(rows.map((row) => [row.usename, row.application_name]));
    expect(byRole.get(BO_ROLE)).toMatch(/^gannar-api-bo:/);
    expect(byRole.get(APP_ROLE)).toMatch(/^gannar-api:/);
  });
});

describe('what the back office may read, whatever order migrations ran in', () => {
  it('runs the reconciliation query', async () => {
    const pool = createTestPool(boUrl, 1);
    try {
      const report = await new ReconciliationService(pool).reconcile();
      expect(report.violations).toEqual([]);
      expect(report.mismatches).toBe(0);
    } finally {
      await pool.end();
    }
  });

  // Before the next test, which re-applies the grants and would hide a migration that forgot to.
  it('runs the reconciliation with its own login, straight after the migrations (T140)', async () => {
    const pool = createTestPool(boUrl, 1);
    try {
      await expect(new ReconciliationService(pool).reconcile()).resolves.toMatchObject({
        status: 'OK',
      });
      await expect(pool.query('SELECT * FROM player_daily_loss')).resolves.toBeDefined();
    } finally {
      await pool.end();
    }
  });

  it('never reads player credentials or revoked tokens, and reads every other table', async () => {
    // The player login (T55, migrations 3000/3100) adds players.password_hash and
    // player_revoked_tokens; both must stay out of the back office's reach.
    await db.pool.query('CREATE TABLE a_table_added_later (id int PRIMARY KEY)');
    await db.pool.query('SELECT apply_backoffice_grants()');
    const pool = createTestPool(boUrl, 1);
    try {
      await expect(pool.query('SELECT player_id FROM players')).resolves.toBeDefined();
      await expect(pool.query('SELECT password_hash FROM players')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(pool.query('SELECT * FROM players')).rejects.toMatchObject({ code: '42501' });
      await expect(pool.query('SELECT * FROM player_revoked_tokens')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(pool.query('SELECT * FROM a_table_added_later')).resolves.toBeDefined();
      // The coverage check: a table of the schema the role cannot read and that is not excluded
      // on purpose would be a screen that fails in production.
      const { rows } = await db.pool.query<{ relname: string }>(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')
           AND c.relname NOT IN ('pgmigrations', 'player_revoked_tokens', 'players')
           AND NOT has_table_privilege($1, c.oid, 'SELECT')`,
        [BO_ROLE],
      );
      expect(rows.map((row) => row.relname)).toEqual([]);
    } finally {
      await pool.end();
      await db.pool.query('DROP TABLE a_table_added_later');
    }
  });
});
