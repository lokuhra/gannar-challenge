import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { RuleSetSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/app-config';
import { DemoResetJob } from '../../src/demo/demo-reset.job';
import { OverrideService } from '../../src/risk/override.service';
import { RulesService } from '../../src/rules/rules.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';

// T40a item 8 (security review H2): the public demo operator can change global rules and player
// overrides. With DEMO_RESET_INTERVAL set, a job restores the baseline rule set (version 1) and
// clears every override, audited under the actor `demo-reset`.
const db = useTestDatabase();
let app: NestFastifyApplication;
let job: DemoResetJob;
let rules: RulesService;
let overrides: OverrideService;
const OPERATOR = { username: 'operator', role: 'operator' } as const;

beforeAll(async () => {
  app = await startApi(db.url, { DEMO_RESET_INTERVAL: '3600' });
  job = app.get(DemoResetJob);
  rules = app.get(RulesService, { strict: false });
  overrides = app.get(OverrideService, { strict: false });
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function activeVersion(): Promise<number> {
  return (await rules.active()).version;
}

async function tamper(): Promise<void> {
  const active = await rules.active();
  const edited = { ...active.rules, holdTtlSeconds: active.rules.holdTtlSeconds - 10 };
  const outcome = await rules.publish({
    actor: OPERATOR,
    baseVersion: active.version,
    rules: edited,
    reason: 'a visitor changes the global rules',
  });
  expect(outcome.kind).toBe('PUBLISHED');
}

async function auditCount(actor: string): Promise<number> {
  const { rows } = await db.pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM rule_audit WHERE actor = $1',
    [actor],
  );
  return rows[0]?.n ?? 0;
}

describe('demo reset job', () => {
  it('does nothing when the rules are the baseline and nothing is overridden', async () => {
    const before = await activeVersion();
    const run = await job.runOnce();
    expect(run).toEqual({ isRuleSetRestored: false, clearedOverrides: 0, isSkipped: false });
    expect(await activeVersion()).toBe(before);
    expect(await auditCount('demo-reset')).toBe(0);
  });

  it('restores the baseline rules and clears every override, with audit rows', async () => {
    await createPlayer(db.pool, 'RESET-1');
    await createPlayer(db.pool, 'RESET-2');
    await db.pool.query(
      `INSERT INTO player_risk (player_id) VALUES ('RESET-1'), ('RESET-2') ON CONFLICT DO NOTHING`,
    );
    for (const playerId of ['RESET-1', 'RESET-2']) {
      const outcome = await overrides.setOverride({
        actor: OPERATOR,
        playerId,
        level: 'BLOCKED',
        reason: 'a visitor blocks a player',
      });
      expect(outcome.kind).toBe('APPLIED');
    }
    await tamper();
    const tampered = await activeVersion();

    const run = await job.runOnce();

    expect(run).toEqual({ isRuleSetRestored: true, clearedOverrides: 2, isSkipped: false });
    const baseline = RuleSetSchema.parse((await rules.version(1))?.rules);
    const active = await rules.active();
    expect(active.version).toBe(tampered + 1);
    expect(active.rules).toEqual(baseline);
    expect(active.publishedBy).toBe('demo-reset');
    const { rows } = await db.pool.query(
      `SELECT player_id FROM player_risk WHERE override_level IS NOT NULL`,
    );
    expect(rows).toEqual([]);
    const { rows: audit } = await db.pool.query<{ kind: string }>(
      `SELECT kind FROM rule_audit WHERE actor = 'demo-reset' `,
    );
    expect(audit.map((row) => row.kind).sort()).toEqual([
      'LEVEL_OVERRIDE_CLEARED',
      'LEVEL_OVERRIDE_CLEARED',
      'RULESET_PUBLISHED',
    ]);
  });
});

describe('demo reset job, repeated and concurrent', () => {
  it('a second run right after changes nothing', async () => {
    const before = await activeVersion();
    const audits = await auditCount('demo-reset');
    expect(await job.runOnce()).toEqual({
      isRuleSetRestored: false,
      clearedOverrides: 0,
      isSkipped: false,
    });
    expect(await activeVersion()).toBe(before);
    expect(await auditCount('demo-reset')).toBe(audits);
  });

  it('two replicas running at once restore once (the other skips)', async () => {
    await tamper();
    const before = await activeVersion();
    const other = await startApi(db.url, { DEMO_RESET_INTERVAL: '3600' });
    try {
      const runs = await Promise.all([job.runOnce(), other.get(DemoResetJob).runOnce()]);
      expect(await activeVersion()).toBe(before + 1);
      expect(runs.filter((run) => run.isRuleSetRestored)).toHaveLength(1);
    } finally {
      await other.close();
    }
  });
});

describe('DEMO_RESET_INTERVAL configuration', () => {
  const base = { DATABASE_URL: 'postgres://x' };

  it('is off by default', () => {
    expect(loadAppConfig(base).demoResetIntervalSeconds).toBeNull();
  });

  it('is read in seconds', () => {
    expect(loadAppConfig({ ...base, DEMO_RESET_INTERVAL: '3600' }).demoResetIntervalSeconds).toBe(
      3600,
    );
  });

  it('refuses an interval under one minute or a non-number', () => {
    expect(() => loadAppConfig({ ...base, DEMO_RESET_INTERVAL: '5' })).toThrow(
      /DEMO_RESET_INTERVAL/,
    );
    expect(() => loadAppConfig({ ...base, DEMO_RESET_INTERVAL: 'hourly' })).toThrow(
      /DEMO_RESET_INTERVAL/,
    );
  });
});
