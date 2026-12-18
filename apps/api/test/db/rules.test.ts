import { RuleSetSchema } from 'contracts';
import { describe, expect, it } from 'vitest';
import { PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

async function activeVersion(): Promise<{ version: number; rules: unknown }> {
  const { rows } = await db.pool.query<{ version: number; rules: unknown }>(
    'SELECT version, rules FROM active_rule_set',
  );
  if (rows.length !== 1 || !rows[0])
    throw new Error(`expected one active rule set, got ${rows.length.toString()}`);
  return rows[0];
}

describe('rule set v1 seed (spec 002 defaults)', () => {
  it('is the active version and matches the contract RuleSet schema', async () => {
    const active = await activeVersion();
    expect(active.version).toBe(1);
    expect(RuleSetSchema.safeParse(active.rules).success).toBe(true);
  });

  it('carries the spec 002 limits, multipliers, thresholds and K = 1', async () => {
    const rules = RuleSetSchema.parse((await activeVersion()).rules);
    expect(rules.limits.minStake).toEqual({ base: '0.10' });
    expect(rules.limits.maxStake).toEqual({ base: '500.00', live: '250.00' });
    expect(rules.limits.maxPayout).toEqual({ base: '50000.00' });
    expect(rules.limits.playerExposure).toEqual({ base: '100000.00' });
    expect(rules.limits.eventLiability).toEqual({ base: '2000000.00' });
    expect(rules.limits.velocityPer10s).toEqual({ base: '20' });
    expect(rules.limits.maxSelections).toEqual({ base: '10' });
    expect(rules.limits.minOdds).toEqual({ base: '1.01' });
    expect(rules.limits.maxOdds).toEqual({ base: '1000.00' });
    expect(rules.levelMultipliers).toEqual({ LOW: 1, MEDIUM: 0.5, HIGH: 0.2 });
    expect(rules.levelThresholds).toEqual({ MEDIUM: 25, HIGH: 50, BLOCKED: 75 });
    expect(rules.deEscalationCooldownSeconds).toBe(900);
    expect(rules.eventLiabilityShards).toBe(1);
    expect(rules.holdTtlSeconds).toBe(120);
  });

  it('is audited as the first publication', async () => {
    const { rows } = await db.pool.query<{ kind: string; to_version: number }>(
      'SELECT kind, to_version FROM rule_audit',
    );
    expect(rows).toEqual([{ kind: 'RULESET_PUBLISHED', to_version: 1 }]);
  });
});

describe('rule sets are immutable versions with one active', () => {
  it('rejects UPDATE and DELETE of a published version', async () => {
    await expect(db.pool.query("UPDATE rule_sets SET reason = 'x'")).rejects.toMatchObject({
      code: PG.raiseException,
    });
    await expect(db.pool.query('DELETE FROM rule_sets')).rejects.toMatchObject({
      code: PG.raiseException,
    });
  });

  it('makes the newest version active and rejects a duplicate version number', async () => {
    const publish = `INSERT INTO rule_sets (version, rules, published_by, reason)
                     SELECT $1, rules, 'operator', 'raise limits' FROM rule_sets WHERE version = 1`;
    await db.pool.query(publish, [2]);
    expect((await activeVersion()).version).toBe(2);
    await expect(db.pool.query(publish, [2])).rejects.toMatchObject({ code: PG.uniqueViolation });
  });

  it('requires a non-blank reason', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO rule_sets (version, rules, published_by, reason) VALUES (9, '{}', 'operator', '  ')",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('rule_audit is append-only', () => {
  it('rejects UPDATE and DELETE', async () => {
    await expect(db.pool.query("UPDATE rule_audit SET reason = 'x'")).rejects.toMatchObject({
      code: PG.raiseException,
    });
    await expect(db.pool.query('DELETE FROM rule_audit')).rejects.toMatchObject({
      code: PG.raiseException,
    });
  });
});
