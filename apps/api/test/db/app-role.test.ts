import { randomBytes } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPool, useTestDatabase } from './test-database';
import { createPlayer } from './fixtures';
import { postWallet, startApi } from '../idempotency/http-app';
import { call, DEMO_OPERATOR } from '../backoffice/backoffice-helpers';
import { debitRequest, expectReconciled, settleRequest } from '../wallet/operations-helpers';
import { reserveRequest } from '../wallet/reserve-helpers';
import { useReconciliation } from '../wallet/reconciliation-helper';

// T40a (security review M1): the API connects as a role with DML and EXECUTE only, never as the
// owner or a superuser. Migrations still run as the owner. The role name is unique per run because
// roles are cluster-wide and every test file has its own database.
const db = useTestDatabase();
useReconciliation(db);
const ROLE = `gannar_t_app_${randomBytes(4).toString('hex')}`;
const PASSWORD = randomBytes(16).toString('hex');
let appUrl = '';
let app: NestFastifyApplication;

function urlFor(user: string, password: string): string {
  const url = new URL(db.url);
  url.username = user;
  url.password = password;
  return url.toString();
}

beforeAll(async () => {
  await db.pool.query('SELECT provision_app_login($1, $2)', [ROLE, PASSWORD]);
  appUrl = urlFor(ROLE, PASSWORD);
  app = await startApi(appUrl);
}, 60_000);

afterAll(async () => {
  await app.close();
  // Privileges in this database depend on the role: drop them before the cluster-wide role.
  await db.pool.query(`DROP OWNED BY "${ROLE}"`);
  await db.pool.query(`DROP ROLE "${ROLE}"`);
});

describe('the API role', () => {
  it('is not a superuser and owns nothing', async () => {
    const { rows } = await db.pool.query<{
      rolsuper: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
    }>('SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $1', [ROLE]);
    expect(rows).toEqual([{ rolsuper: false, rolcreaterole: false, rolcreatedb: false }]);
    const owned = await db.pool.query(
      `SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = $1`,
      [ROLE],
    );
    expect(owned.rowCount).toBe(0);
  });

  it('runs a whole bet and a back-office login with DML and EXECUTE only', async () => {
    await createPlayer(db.pool, 'APP-ROLE-1');
    const reserved = await postWallet(app, 'reserve', reserveRequest({ playerId: 'APP-ROLE-1' }));
    expect(reserved.status).toBe(200);
    const bet = { reserveId: String(reserved.body.reserveId), playerId: 'APP-ROLE-1' };
    expect((await postWallet(app, 'debit', debitRequest(bet))).status).toBe(200);
    expect((await postWallet(app, 'settle', settleRequest(bet, 'WON', '20.00'))).status).toBe(200);
    const login = await call(app, 'POST', '/v1/backoffice/auth/login', { body: DEMO_OPERATOR });
    expect(login.status).toBe(200);
    await expectReconciled(db.pool, 'APP-ROLE-1');
  });
});

describe('what the API role cannot do', () => {
  const FORBIDDEN: readonly (readonly [string, string])[] = [
    ['DROP TABLE', 'DROP TABLE wallets'],
    ['TRUNCATE (skips row triggers)', 'TRUNCATE ledger'],
    ['TRUNCATE a mutable table', 'TRUNCATE sessions'],
    ['CREATE TABLE', 'CREATE TABLE intruder (id int)'],
    ['ALTER TABLE', 'ALTER TABLE wallets ADD COLUMN x int'],
    ['DISABLE TRIGGER', 'ALTER TABLE ledger DISABLE TRIGGER ledger_append_only'],
    ['UPDATE of the ledger', 'UPDATE ledger SET kind = kind'],
    ['DELETE of a decision', 'DELETE FROM decisions'],
    ['DELETE of an operation', 'DELETE FROM operations'],
    ['UPDATE of a rule set', 'UPDATE rule_sets SET version = version'],
    ['write to the migrations table', 'DELETE FROM pgmigrations'],
    ['CREATE ROLE', 'CREATE ROLE intruder'],
    ['provisioning a login', "SELECT provision_app_login('intruder', 'a-long-enough-password')"],
  ];

  it.each(FORBIDDEN)('cannot %s', async (_name, statement) => {
    const pool = createTestPool(appUrl, 1);
    try {
      await expect(pool.query(statement)).rejects.toMatchObject({ code: '42501' });
    } finally {
      await pool.end();
    }
  });
});

describe('grants and provisioning', () => {
  it('reaches tables added by later migrations (default privileges)', async () => {
    await db.pool.query('CREATE TABLE later_table (id int PRIMARY KEY)');
    const pool = createTestPool(appUrl, 1);
    try {
      await pool.query('INSERT INTO later_table VALUES (1)');
      expect((await pool.query('SELECT id FROM later_table')).rows).toEqual([{ id: 1 }]);
    } finally {
      await pool.end();
      await db.pool.query('DROP TABLE later_table');
    }
  });

  it('provisioning again rotates the password and keeps the grants', async () => {
    const next = randomBytes(16).toString('hex');
    await db.pool.query('SELECT provision_app_login($1, $2)', [ROLE, next]);
    const pool = createTestPool(urlFor(ROLE, next), 1);
    try {
      expect((await pool.query('SELECT count(*)::int AS n FROM players')).rows[0]).toBeDefined();
    } finally {
      await pool.end();
    }
  });

  it('refuses a weak password and an unsafe role name', async () => {
    await expect(
      db.pool.query('SELECT provision_app_login($1, $2)', [ROLE, 'short']),
    ).rejects.toThrow();
    await expect(
      db.pool.query('SELECT provision_app_login($1, $2)', [
        'x"; DROP TABLE wallets; --',
        'a-long-enough-password',
      ]),
    ).rejects.toThrow();
  });
});
