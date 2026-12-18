import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { pageOf, RuleChangeSchema, RuleSetVersionSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import { ruleSetV1, ruleSetWith } from '../rules/rule-set-fixtures';
import { call, DEMO_OPERATOR, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// spec 002 CA-6 / spec 001 CA-8 over HTTP: rule sets are read, published with baseVersion
// (409 when stale), validated (400 RULESET_INVALID with field paths) and audited with the author.
const db = useTestDatabase();
let app: NestFastifyApplication;
let operator: string;
let viewer: string;

const RULES = '/v1/backoffice/rules';
const HistoryPageSchema = pageOf(RuleChangeSchema.strict());

beforeAll(async () => {
  app = await startApi(db.url);
  operator = await login(app, DEMO_OPERATOR);
  viewer = await login(app, DEMO_VIEWER);
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function activeVersion(): Promise<number> {
  const answer = await call(app, 'GET', `${RULES}/active`, { cookie: viewer });
  return RuleSetVersionSchema.parse(answer.body).version;
}

function maxStake(value: string): ReturnType<typeof ruleSetV1> {
  return ruleSetWith((rules) => {
    rules.limits.maxStake.base = value;
  });
}

describe('GET /v1/backoffice/rules/active and /rules/{version}', () => {
  it('returns the rule set in force with the contract shape', async () => {
    const answer = await call(app, 'GET', `${RULES}/active`, { cookie: viewer });
    expect(answer.status).toBe(200);
    const body = RuleSetVersionSchema.strict().parse(answer.body);
    expect(body.version).toBe(1);
    expect(body.rules).toEqual(ruleSetV1());
  });

  it('returns a past version, 404 for one that does not exist or is not a version number', async () => {
    const answer = await call(app, 'GET', `${RULES}/1`, { cookie: viewer });
    expect(RuleSetVersionSchema.strict().parse(answer.body).version).toBe(1);
    expectError(await call(app, 'GET', `${RULES}/999`, { cookie: viewer }), 404, 'NOT_FOUND');
    expectError(await call(app, 'GET', `${RULES}/0`, { cookie: viewer }), 404, 'NOT_FOUND');
    expectError(await call(app, 'GET', `${RULES}/abc`, { cookie: viewer }), 404, 'NOT_FOUND');
  });
});

describe('POST /v1/backoffice/rules', () => {
  it('publishes a new version (201), effective at once, audited with the operator and reason', async () => {
    const base = await activeVersion();
    const answer = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: base, rules: maxStake('400.00'), reason: 'Weekend max stake cut' },
    });
    expect(answer.status).toBe(201);
    const published = RuleSetVersionSchema.strict().parse(answer.body);
    expect(published).toMatchObject({
      version: base + 1,
      publishedBy: 'operator',
      reason: 'Weekend max stake cut',
    });
    expect(published.rules.limits.maxStake.base).toBe('400.00');
    expect(await activeVersion()).toBe(base + 1);

    const history = HistoryPageSchema.parse(
      (await call(app, 'GET', `${RULES}/history`, { cookie: viewer })).body,
    );
    expect(history.items[0]).toMatchObject({
      kind: 'RULESET_PUBLISHED',
      actor: 'operator',
      reason: 'Weekend max stake cut',
      fromVersion: base,
      toVersion: base + 1,
      diff: [{ path: 'limits.maxStake.base', before: '500.00', after: '400.00' }],
    });
  });

  it('answers 409 RULESET_STALE when the base version is no longer active', async () => {
    const base = await activeVersion();
    const answer = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: base - 1, rules: maxStake('300.00'), reason: 'Edited an old version' },
    });
    expectError(answer, 409, 'RULESET_STALE');
    expect(await activeVersion()).toBe(base);
  });
});

describe('POST /v1/backoffice/rules refusals', () => {
  it('answers 400 RULESET_INVALID with the field paths of every problem', async () => {
    const base = await activeVersion();
    const rules = ruleSetWith((draft) => {
      draft.levelMultipliers.MEDIUM = 0.1;
      draft.levelMultipliers.HIGH = 0.3;
    });
    const answer = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: base, rules, reason: '   ok   ' },
    });
    const error = expectError(answer, 400, 'RULESET_INVALID');
    const paths = (error.details ?? []).map((detail) => detail.path);
    expect(paths).toEqual(expect.arrayContaining(['reason', 'rules.levelMultipliers.HIGH']));
    expect(await activeVersion()).toBe(base);
  });

  it('answers 400 RULESET_INVALID for a rule set that breaks the contract schema', async () => {
    const base = await activeVersion();
    const answer = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: base, rules: { limits: {} }, reason: 'Broken rules document' },
    });
    const error = expectError(answer, 400, 'RULESET_INVALID');
    expect((error.details ?? []).length).toBeGreaterThan(0);
  });

  it('answers 400 VALIDATION_FAILED for a malformed envelope', async () => {
    const answer = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: 'one', rules: ruleSetV1(), reason: 'Malformed base version' },
    });
    expectError(answer, 400, 'VALIDATION_FAILED');
    const extra = await call(app, 'POST', RULES, {
      cookie: operator,
      body: { baseVersion: 1, rules: ruleSetV1(), reason: 'Unknown field', force: true },
    });
    expectError(extra, 400, 'VALIDATION_FAILED');
  });
});

describe('GET /v1/backoffice/rules/history', () => {
  it('pages newest first with an opaque cursor', async () => {
    for (const value of ['350.00', '340.00', '330.00']) {
      const base = await activeVersion();
      const answer = await call(app, 'POST', RULES, {
        cookie: operator,
        body: { baseVersion: base, rules: maxStake(value), reason: `Max stake to ${value}` },
      });
      expect(answer.status).toBe(201);
    }
    const first = HistoryPageSchema.parse(
      (await call(app, 'GET', `${RULES}/history?limit=2`, { cookie: viewer })).body,
    );
    expect(first.items.map((item) => item.reason)).toEqual([
      'Max stake to 330.00',
      'Max stake to 340.00',
    ]);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = HistoryPageSchema.parse(
      (
        await call(
          app,
          'GET',
          `${RULES}/history?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
          { cookie: viewer },
        )
      ).body,
    );
    expect(second.items[0]?.reason).toBe('Max stake to 350.00');
  });

  it('answers 400 for a cursor that does not decode and for a limit out of range', async () => {
    expectError(
      await call(app, 'GET', `${RULES}/history?cursor=not-a-cursor`, { cookie: viewer }),
      400,
      'VALIDATION_FAILED',
    );
    expectError(
      await call(app, 'GET', `${RULES}/history?limit=0`, { cookie: viewer }),
      400,
      'VALIDATION_FAILED',
    );
    expectError(
      await call(app, 'GET', `${RULES}/history?limit=201`, { cookie: viewer }),
      400,
      'VALIDATION_FAILED',
    );
  });
});
