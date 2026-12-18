import type { ExecutionContext } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AllowRoles, SessionGuard } from '../../src/backoffice/auth/session.guard';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import { ruleSetWith } from '../rules/rule-set-fixtures';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { call, DEMO_OPERATOR, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// T12: every endpoint of the contract `backoffice` tag needs a session (401 without one) and the
// write routes need the operator role (viewer 403, spec 004 CA-6 API side). Deny by default.
const db = useTestDatabase();
useReconciliation(db);
let app: NestFastifyApplication;
let viewer: string;
let operator: string;

const PLAYER = 'acc-1';
const UNKNOWN_DECISION = '00000000-0000-4000-8000-000000000000';

const OVERRIDE_BODY = { level: 'HIGH', reason: 'Suspected arbitrage ring' };
const publishBody = (): unknown => ({
  baseVersion: 1,
  rules: ruleSetWith((rules) => {
    rules.limits.maxStake.base = '400.00';
  }),
  reason: 'Lower the max stake for the weekend',
});

interface Route {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly body?: () => unknown;
}

/** Every operation of the `backoffice` tag that needs a session (login is the only public one). */
const SESSION_ROUTES: readonly Route[] = [
  { method: 'POST', url: '/v1/backoffice/auth/logout' },
  { method: 'GET', url: '/v1/backoffice/auth/me' },
  { method: 'GET', url: '/v1/backoffice/overview' },
  { method: 'GET', url: '/v1/backoffice/stream' },
  { method: 'GET', url: '/v1/backoffice/players' },
  { method: 'GET', url: `/v1/backoffice/players/${PLAYER}` },
  {
    method: 'PUT',
    url: `/v1/backoffice/players/${PLAYER}/level-override`,
    body: () => OVERRIDE_BODY,
  },
  { method: 'GET', url: '/v1/backoffice/decisions' },
  { method: 'GET', url: `/v1/backoffice/decisions/${UNKNOWN_DECISION}` },
  { method: 'GET', url: '/v1/backoffice/rules/active' },
  { method: 'POST', url: '/v1/backoffice/rules', body: publishBody },
  { method: 'GET', url: '/v1/backoffice/rules/history' },
  { method: 'GET', url: '/v1/backoffice/rules/1' },
  { method: 'GET', url: '/v1/backoffice/reconciliation' },
  { method: 'GET', url: '/v1/backoffice/dead-letters' },
];

/** Reads a viewer may do (the stream is tested over a real socket in overview.test.ts). */
const READ_ROUTES: readonly (readonly [string, number])[] = [
  ['/v1/backoffice/auth/me', 200],
  ['/v1/backoffice/overview', 200],
  ['/v1/backoffice/players', 200],
  [`/v1/backoffice/players/${PLAYER}`, 200],
  ['/v1/backoffice/decisions', 200],
  [`/v1/backoffice/decisions/${UNKNOWN_DECISION}`, 404],
  ['/v1/backoffice/rules/active', 200],
  ['/v1/backoffice/rules/history', 200],
  ['/v1/backoffice/rules/1', 200],
  ['/v1/backoffice/reconciliation', 200],
  ['/v1/backoffice/dead-letters', 200],
];

beforeAll(async () => {
  app = await startApi(db.url);
  await createPlayer(db.pool, PLAYER);
  viewer = await login(app, DEMO_VIEWER);
  operator = await login(app, DEMO_OPERATOR);
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('401 without a session', () => {
  it.each(SESSION_ROUTES.map((route) => [route.method, route.url, route] as const))(
    '%s %s',
    async (method, url, route) => {
      const answer = await call(app, method, url, route.body ? { body: route.body() } : {});
      expectError(answer, 401, 'UNAUTHORIZED');
    },
  );

  it('the provider key is not a back-office credential', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/players', {
      headers: { 'x-provider-key': 'test-provider-key-0123456789abcdef' },
    });
    expectError(answer, 401, 'UNAUTHORIZED');
  });
});

describe('403 for the viewer role on write routes (spec 004 CA-6, API side)', () => {
  it('cannot publish a rule set, and no version is created', async () => {
    const answer = await call(app, 'POST', '/v1/backoffice/rules', {
      cookie: viewer,
      body: publishBody(),
    });
    expectError(answer, 403, 'FORBIDDEN');
    const { rows } = await db.pool.query<{ max: number }>('SELECT max(version) FROM rule_sets');
    expect(rows[0]?.max).toBe(1);
  });

  it('is refused before the body is validated (no shape oracle for viewers)', async () => {
    const answer = await call(app, 'POST', '/v1/backoffice/rules', {
      cookie: viewer,
      body: { nonsense: true },
    });
    expectError(answer, 403, 'FORBIDDEN');
  });

  it('cannot override a level, and nothing is stored or audited', async () => {
    const answer = await call(app, 'PUT', `/v1/backoffice/players/${PLAYER}/level-override`, {
      cookie: viewer,
      body: OVERRIDE_BODY,
    });
    expectError(answer, 403, 'FORBIDDEN');
    const { rows } = await db.pool.query<{ count: string }>(
      'SELECT count(*) FROM rule_audit WHERE player_id = $1',
      [PLAYER],
    );
    expect(rows[0]?.count).toBe('0');
  });

  it('the operator role may do both', async () => {
    const published = await call(app, 'POST', '/v1/backoffice/rules', {
      cookie: operator,
      body: publishBody(),
    });
    expect(published.status).toBe(201);
    const overridden = await call(app, 'PUT', `/v1/backoffice/players/${PLAYER}/level-override`, {
      cookie: operator,
      body: OVERRIDE_BODY,
    });
    expect(overridden.status).toBe(200);
  });
});

describe('the viewer role reads everything', () => {
  it.each(READ_ROUTES)('GET %s -> %i', async (url, status) => {
    const answer = await call(app, 'GET', url, { cookie: viewer });
    expect(answer.status).toBe(status);
  });
});

describe('deny by default', () => {
  function contextFor(handler: () => void, cookie: string): ExecutionContext {
    const request = { method: 'GET', headers: { cookie } };
    return {
      getHandler: () => handler,
      getClass: () => class Unannotated {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it('a route that declares no allowed roles is refused even to the operator', async () => {
    const guard = app.get(SessionGuard);
    const unannotated = (): void => undefined;
    await expect(guard.canActivate(contextFor(unannotated, operator))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('a route that allows only operators refuses the viewer', async () => {
    const guard = app.get(SessionGuard);
    class Annotated {
      @AllowRoles('operator')
      write(): void {
        return undefined;
      }
    }
    const handler = Object.getOwnPropertyDescriptor(Annotated.prototype, 'write')
      ?.value as () => void;
    await expect(guard.canActivate(contextFor(handler, viewer))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(guard.canActivate(contextFor(handler, operator))).resolves.toBe(true);
  });
});
