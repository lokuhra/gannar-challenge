import type { RuleSet } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuleSetCache } from '../../src/rules/rule-set.cache';
import { RulesRepository } from '../../src/rules/rules.repository';
import { RulesService, type PublishOutcome } from '../../src/rules/rules.service';
import { PG } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { OPERATOR, VIEWER, ruleSetWith } from './rule-set-fixtures';

const db = useTestDatabase();
let cache: RuleSetCache;
let service: RulesService;

beforeAll(async () => {
  cache = new RuleSetCache(db.pool, { isListening: false });
  await cache.start();
  service = new RulesService(new RulesRepository(db.pool), cache);
});

afterAll(async () => {
  await cache.stop();
});

async function activeVersion(): Promise<number> {
  return (await service.active()).version;
}

async function counts(): Promise<{ versions: number; audits: number }> {
  const { rows } = await db.pool.query<{ versions: number; audits: number }>(
    `SELECT (SELECT count(*)::int FROM rule_sets) AS versions,
            (SELECT count(*)::int FROM rule_audit) AS audits`,
  );
  return rows[0] ?? { versions: -1, audits: -1 };
}

let changeSequence = 0;

/** A valid set that differs from every earlier one (max stake lowered by one cent per call). */
function freshRules(): RuleSet {
  changeSequence += 1;
  const cents = 50_000 - changeSequence;
  return ruleSetWith((r) => {
    r.limits.maxStake = { base: (cents / 100).toFixed(2) };
  });
}

function published(outcome: PublishOutcome): Extract<PublishOutcome, { kind: 'PUBLISHED' }> {
  if (outcome.kind !== 'PUBLISHED') throw new Error(`expected PUBLISHED, got ${outcome.kind}`);
  return outcome;
}

describe('publish a rule set (spec 002 CA-6: version and reason audited)', () => {
  it('creates baseVersion + 1, makes it active and keeps the old version queryable', async () => {
    const base = await activeVersion();
    const rules = freshRules();
    const outcome = published(
      await service.publish({
        actor: OPERATOR,
        baseVersion: base,
        rules,
        reason: 'Lower max stake',
      }),
    );
    expect(outcome.ruleSet).toMatchObject({
      version: base + 1,
      rules,
      publishedBy: 'operator',
      reason: 'Lower max stake',
    });
    expect(await activeVersion()).toBe(base + 1);
    expect((await service.version(base))?.version).toBe(base);
    expect((await service.version(base))?.rules.limits.maxStake).not.toEqual(rules.limits.maxStake);
  });

  it('writes one audit row with actor, reason, from/to versions and the diff', async () => {
    const base = await activeVersion();
    const before = (await service.active()).rules;
    const rules = ruleSetWith((r) => {
      r.limits = before.limits;
      r.levelMultipliers.HIGH = 0.1;
    });
    const outcome = published(
      await service.publish({ actor: OPERATOR, baseVersion: base, rules, reason: 'Tighter HIGH' }),
    );
    const { rows } = await db.pool.query(
      `SELECT kind, actor, reason, from_version, to_version, player_id, diff
       FROM rule_audit WHERE to_version = $1`,
      [outcome.ruleSet.version],
    );
    expect(rows).toEqual([
      {
        kind: 'RULESET_PUBLISHED',
        actor: 'operator',
        reason: 'Tighter HIGH',
        from_version: base,
        to_version: base + 1,
        player_id: null,
        diff: [{ path: 'levelMultipliers.HIGH', before: 0.2, after: 0.1 }],
      },
    ]);
  });
});

describe('publish takes effect on the publishing replica at once', () => {
  it('applies on the publishing instance at the next request, without waiting for a refresh', async () => {
    const base = await activeVersion();
    const outcome = published(
      await service.publish({
        actor: OPERATOR,
        baseVersion: base,
        rules: freshRules(),
        reason: 'Apply now',
      }),
    );
    expect(cache.version).toBe(outcome.ruleSet.version);
    expect((await cache.current()).version).toBe(outcome.ruleSet.version);
  });
});

describe('publish concurrency: optimistic check on baseVersion', () => {
  it('answers STALE (409 RULESET_STALE) when baseVersion is no longer active and writes nothing', async () => {
    const base = await activeVersion();
    published(
      await service.publish({
        actor: OPERATOR,
        baseVersion: base,
        rules: freshRules(),
        reason: 'First',
      }),
    );
    const before = await counts();
    const stale = await service.publish({
      actor: OPERATOR,
      baseVersion: base,
      rules: freshRules(),
      reason: 'Second, edited from the old version',
    });
    expect(stale).toEqual({ kind: 'STALE', activeVersion: base + 1 });
    const future = await service.publish({
      actor: OPERATOR,
      baseVersion: base + 50,
      rules: freshRules(),
      reason: 'From a version that does not exist',
    });
    expect(future).toEqual({ kind: 'STALE', activeVersion: base + 1 });
    expect(await counts()).toEqual(before);
  });

  it('lets exactly one of 12 concurrent publications with the same baseVersion win', async () => {
    const base = await activeVersion();
    const before = await counts();
    const outcomes = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        service.publish({
          actor: OPERATOR,
          baseVersion: base,
          rules: freshRules(),
          reason: `Concurrent ${index.toString()}`,
        }),
      ),
    );
    expect(outcomes.filter((outcome) => outcome.kind === 'PUBLISHED')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.kind === 'STALE')).toHaveLength(11);
    expect(await counts()).toEqual({ versions: before.versions + 1, audits: before.audits + 1 });
    expect(await activeVersion()).toBe(base + 1);
  });
});

describe('publish refusals: invalid sets and roles (conventions/05 deny by default)', () => {
  it('rejects an invalid set with field errors (400 RULESET_INVALID) and writes nothing', async () => {
    const base = await activeVersion();
    const before = await counts();
    const invalid = ruleSetWith((r) => (r.levelMultipliers = { LOW: 0.5, MEDIUM: 0.7, HIGH: 0.2 }));
    const outcome = await service.publish({
      actor: OPERATOR,
      baseVersion: base,
      rules: invalid,
      reason: 'Bad multipliers',
    });
    expect(outcome).toEqual({
      kind: 'INVALID',
      issues: [{ path: 'rules.levelMultipliers.MEDIUM', issue: expect.any(String) as string }],
    });
    expect(await counts()).toEqual(before);
  });

  it('rejects a set identical to the active one and a missing reason', async () => {
    const active = await service.active();
    const same = await service.publish({
      actor: OPERATOR,
      baseVersion: active.version,
      rules: active.rules,
      reason: 'No change at all',
    });
    expect(same.kind === 'INVALID' && same.issues.map((issue) => issue.path)).toEqual(['rules']);
    const noReason = await service.publish({
      actor: OPERATOR,
      baseVersion: active.version,
      rules: freshRules(),
      reason: '   ',
    });
    expect(noReason.kind === 'INVALID' && noReason.issues.map((issue) => issue.path)).toEqual([
      'reason',
    ]);
  });

  it('denies a viewer (403 FORBIDDEN) before looking at the set and writes nothing', async () => {
    const before = await counts();
    const outcome = await service.publish({
      actor: VIEWER,
      baseVersion: await activeVersion(),
      rules: freshRules(),
      reason: 'Viewer tries to publish',
    });
    expect(outcome).toEqual({ kind: 'FORBIDDEN' });
    expect(await counts()).toEqual(before);
  });
});

describe('published versions and their audit are immutable (enforced by the database)', () => {
  it.each([
    "UPDATE rule_sets SET reason = 'tampered'",
    "UPDATE rule_sets SET rules = jsonb_set(rules, '{holdTtlSeconds}', '999')",
    'DELETE FROM rule_sets WHERE version = 1',
    'TRUNCATE rule_sets CASCADE',
    "UPDATE rule_audit SET actor = 'someone-else'",
    'DELETE FROM rule_audit',
    'TRUNCATE rule_audit',
  ])('rejects: %s', async (statement) => {
    await expect(db.pool.query(statement)).rejects.toMatchObject({ code: PG.raiseException });
  });
});

describe('read side: active, one version, history', () => {
  it('returns undefined for an unknown version', async () => {
    expect(await service.version(9_999)).toBeUndefined();
  });

  it('pages the audit history newest first with a cursor', async () => {
    const all = await service.history({ limit: 200 });
    expect(all.items.length).toBeGreaterThanOrEqual(3);
    expect(all.nextCursor).toBeNull();
    const versions = all.items.map((item) => item.toVersion ?? 0);
    expect(versions).toEqual([...versions].sort((a, b) => b - a));
    expect(all.items.at(-1)).toMatchObject({
      kind: 'RULESET_PUBLISHED',
      toVersion: 1,
      fromVersion: null,
    });

    const first = await service.history({ limit: 2 });
    expect(first.items).toEqual(all.items.slice(0, 2));
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await service.history({ limit: 2, cursor: first.nextCursor ?? '' });
    expect(second.items).toEqual(all.items.slice(2, 4));
  });

  it('rejects a malformed cursor', async () => {
    await expect(service.history({ limit: 2, cursor: 'not-a-cursor' })).rejects.toThrow();
  });
});
