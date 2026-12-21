import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { RuleSetSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SessionRepository } from '../../src/backoffice/auth/session.repository';
import { loadAppConfig } from '../../src/config/app-config';
import { DemoResetJob } from '../../src/demo/demo-reset.job';
import { OverrideService } from '../../src/risk/override.service';
import { RulesService } from '../../src/rules/rules.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import { reserve, reserveRequest, reserveServiceFor, selection } from '../wallet/reserve-helpers';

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

// F1: a deployment applies the owner script (K = 8), which the rule editor cannot do. The reset
// must restore the baseline limits under that K instead of being refused by the K check.
describe('demo reset job on a deployment with K = 8', () => {
  async function applyShardScript(): Promise<void> {
    const active = await rules.active();
    await db.pool.query(
      `INSERT INTO rule_sets (version, rules, published_by, reason)
       VALUES ($1, $2::jsonb, 'system', 'test: event liability sharded 1 -> 8')`,
      [active.version + 1, JSON.stringify({ ...active.rules, eventLiabilityShards: 8 })],
    );
  }

  it('restores the baseline limits, keeps K = 8 and the raised event cap, and audits it', async () => {
    await applyShardScript();
    const active = await rules.active();
    expect(active.rules.eventLiabilityShards).toBe(8);
    const raised = {
      ...active.rules,
      limits: {
        ...active.rules.limits,
        maxStake: { base: '0.20', live: '0.20' },
        eventLiability: { base: '9000000.00' },
      },
    };
    const tampered = await rules.publish({
      actor: OPERATOR,
      baseVersion: active.version,
      rules: raised,
      reason: 'a visitor sets a tiny maximum stake and raises the event cap',
    });
    expect(tampered.kind).toBe('PUBLISHED');
    const before = await activeVersion();
    const audits = await auditCount('demo-reset');

    const run = await job.runOnce();

    expect(run).toEqual({ isRuleSetRestored: true, clearedOverrides: 0, isSkipped: false });
    const baseline = RuleSetSchema.parse((await rules.version(1))?.rules);
    const restored = await rules.active();
    expect(restored.version).toBe(before + 1);
    expect(restored.publishedBy).toBe('demo-reset');
    expect(restored.rules.eventLiabilityShards).toBe(8);
    expect(restored.rules.limits.eventLiability).toEqual({ base: '9000000.00' });
    expect(restored.rules).toEqual({
      ...baseline,
      eventLiabilityShards: 8,
      limits: { ...baseline.limits, eventLiability: { base: '9000000.00' } },
    });
    expect(await auditCount('demo-reset')).toBe(audits + 1);
  });

  it('a second run right after changes nothing', async () => {
    const before = await activeVersion();
    expect(await job.runOnce()).toEqual({
      isRuleSetRestored: false,
      clearedOverrides: 0,
      isSkipped: false,
    });
    expect(await activeVersion()).toBe(before);
  });
});

// T164b (D182): the live odds floor is published by an ops script; the hourly reset must not
// erase it, or a near-certain live side would be on offer again until the next script run.
describe('demo reset job keeps the live odds floor', () => {
  async function publishLiveFloor(live: string): Promise<void> {
    const active = await rules.active();
    const outcome = await rules.publish({
      actor: OPERATOR,
      baseVersion: active.version,
      rules: {
        ...active.rules,
        holdTtlSeconds: active.rules.holdTtlSeconds - 10,
        limits: { ...active.rules.limits, minOdds: { base: '1.01', live } },
      },
      reason: 'live floor and a visitor edit',
    });
    expect(outcome.kind).toBe('PUBLISHED');
  }

  it('restores the baseline but keeps minOdds.live = 1.05, and a live 1.04 is still refused', async () => {
    await publishLiveFloor('1.05');
    const run = await job.runOnce();
    expect(run.isRuleSetRestored).toBe(true);
    const baseline = RuleSetSchema.parse((await rules.version(1))?.rules);
    const restored = await rules.active();
    expect(restored.rules.limits.minOdds).toEqual({ base: '1.01', live: '1.05' });
    expect(restored.rules.holdTtlSeconds).toBe(baseline.holdTtlSeconds);
    expect(restored.rules.limits.maxStake).toEqual(baseline.limits.maxStake);
    await createPlayer(db.pool, 'FLOOR-1', 100_000n);
    const request = reserveRequest({
      playerId: 'FLOOR-1',
      stake: '10.00',
      selections: [selection('FLOOR-EVT', '1.04', { isLive: true })],
    });
    const response = await reserve(reserveServiceFor(db.pool, restored.version), request);
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_OUT_OF_RANGE']);
  });

  it.each(['500.00', '1.20'])('brings a live floor of %s back to 1.05', async (live) => {
    await publishLiveFloor(live);
    await job.runOnce();
    expect((await rules.active()).rules.limits.minOdds).toEqual({ base: '1.01', live: '1.05' });
  });
});

describe('demo reset job over an unparseable live floor', () => {
  // T164d: a stored value the odds pattern rejects (written past the rule editor) must not abort
  // the run before the overrides are cleared and the sessions purged.
  it('still resets when the active live floor is unparseable', async () => {
    await createPlayer(db.pool, 'BROKEN-1');
    await db.pool.query(
      `INSERT INTO player_risk (player_id) VALUES ('BROKEN-1') ON CONFLICT DO NOTHING`,
    );
    const override = await overrides.setOverride({
      actor: OPERATOR,
      playerId: 'BROKEN-1',
      level: 'BLOCKED',
      reason: 'a visitor blocks a player',
    });
    expect(override.kind).toBe('APPLIED');
    const active = await rules.active();
    const broken = {
      ...active.rules,
      limits: { ...active.rules.limits, minOdds: { base: '1.01', live: 'abc' } },
    };
    await db.pool.query(
      `INSERT INTO rule_sets (version, rules, published_by, reason)
       VALUES ($1, $2::jsonb, 'system', 'test: unparseable live floor')`,
      [active.version + 1, JSON.stringify(broken)],
    );

    const run = await job.runOnce();

    expect(run).toEqual({ isRuleSetRestored: true, clearedOverrides: 1, isSkipped: false });
    const restored = await rules.active();
    expect(restored.publishedBy).toBe('demo-reset');
    expect(restored.rules.limits.minOdds).toEqual({ base: '1.01' });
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

// T87 (security review S7): operator sessions and revoked player tokens are never deleted, so the
// tables only grow. The hourly job drops the rows whose expiry passed more than a day ago. A
// revoked token that has not expired stays revoked: it is still the only thing that blocks it.
describe('demo reset job purges expired sessions', () => {
  const hash = (seed: string): Buffer => Buffer.alloc(32, seed);

  async function insertSession(seed: string, expiresAt: string, revoked: boolean): Promise<void> {
    await db.pool.query(
      `INSERT INTO operators (username, role, password_hash)
       VALUES ('operator', 'operator', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$b3BlcmF0b3JoYXNo')
       ON CONFLICT DO NOTHING`,
    );
    await db.pool.query(
      `INSERT INTO sessions (token_hash, username, created_at, expires_at, revoked_at)
       VALUES ($1, 'operator', now() - interval '5 days', ${expiresAt},
               ${revoked ? "now() - interval '2 days'" : 'NULL'})`,
      [hash(seed)],
    );
  }

  it('deletes only the sessions that expired more than a day ago', async () => {
    await insertSession('a', "now() + interval '1 hour'", false); // live
    await insertSession('b', "now() + interval '1 hour'", true); // revoked, not expired yet
    await insertSession('c', "now() - interval '1 hour'", false); // expired, inside the grace day
    await insertSession('d', "now() - interval '2 days'", true); // expired and revoked, past grace
    await insertSession('e', "now() - interval '2 days'", false); // expired, past grace

    await job.runOnce();

    const { rows } = await db.pool.query<{ token_hash: Buffer }>(
      'SELECT token_hash FROM sessions ORDER BY token_hash',
    );
    // a, b and c stay (first byte 0x61, 0x62, 0x63); d and e are gone
    expect(rows.map((row) => row.token_hash[0])).toEqual([0x61, 0x62, 0x63]);
  });

  it('keeps a revoked player token until it expires plus the grace day', async () => {
    await createPlayer(db.pool, 'PURGE-1');
    await db.pool.query(
      `INSERT INTO player_revoked_tokens (player_id, jti, expires_at) VALUES
         ('PURGE-1', 'live', now() + interval '1 hour'),
         ('PURGE-1', 'grace', now() - interval '1 hour'),
         ('PURGE-1', 'old', now() - interval '2 days')`,
    );

    await job.runOnce();

    const { rows } = await db.pool.query<{ jti: string }>(
      `SELECT jti FROM player_revoked_tokens WHERE player_id = 'PURGE-1' ORDER BY jti`,
    );
    expect(rows.map((row) => row.jti)).toEqual(['grace', 'live']);
  });

  it('never purges from the request path: createSession leaves old rows alone', async () => {
    await insertSession('f', "now() - interval '3 days'", false);
    await new SessionRepository(db.pool).createSession(hash('g'), 'operator', 60);
    const { rows } = await db.pool.query(`SELECT 1 FROM sessions WHERE token_hash = $1`, [
      hash('f'),
    ]);
    expect(rows).toHaveLength(1);
  });
});
