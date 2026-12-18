import { beforeAll, describe, expect, it } from 'vitest';
import type { OverrideCommand } from '../../src/risk/override.service';
import { useTestDatabase } from '../db/test-database';
import {
  levelHistory,
  playBet,
  playBets,
  publishProfileRules,
  richPlayer,
  riskHarness,
  storedRisk,
  type ProfileBet,
  type RiskHarness,
} from '../risk/risk-helpers';

// spec 002 CA-8: an operator override level takes effect on the next bet and is audited
// (rule_audit, who/when/before/after/reason) and recorded in the level history.
const db = useTestDatabase();
const OPERATOR = { username: 'operator', role: 'operator' } as const;
let harness: RiskHarness;

beforeAll(async () => {
  await publishProfileRules(db.pool);
  harness = riskHarness(db.pool);
});

function command(playerId: string, overrides: Partial<OverrideCommand> = {}): OverrideCommand {
  return {
    actor: OPERATOR,
    playerId,
    level: 'HIGH',
    reason: 'Suspected arbitrage, review pending',
    ...overrides,
  };
}

interface AuditRow {
  kind: string;
  actor: string;
  reason: string;
  diff: unknown;
}

async function auditRows(playerId: string): Promise<AuditRow[]> {
  const { rows } = await db.pool.query<AuditRow>(
    `SELECT kind, actor, reason, diff FROM rule_audit WHERE player_id = $1
     ORDER BY changed_at, change_id`,
    [playerId],
  );
  return rows;
}

describe('spec 002 CA-8: operator override', () => {
  it('HIGH takes effect on the next bet: limits x0.2, the response reports HIGH', async () => {
    const playerId = await richPlayer(db.pool, 'ovr');
    const before = await playBet(harness, playerId, { stake: '250.00', odds: ['2.00'] });
    expect(before).toMatchObject({ riskLevel: 'LOW', decision: 'ACCEPTED' });

    expect(await harness.overrides.setOverride(command(playerId))).toMatchObject({
      kind: 'APPLIED',
      level: 'HIGH',
    });
    const after = await playBet(harness, playerId, { stake: '100.01', odds: ['2.00'] });
    expect(after).toMatchObject({ riskLevel: 'HIGH', reasonCodes: ['STAKE_ABOVE_MAX'] });
  });

  it('is audited with actor, reason and before/after, and recorded in the level history', async () => {
    const playerId = await richPlayer(db.pool, 'audit');
    await harness.overrides.setOverride(command(playerId, { level: 'BLOCKED' }));
    expect(await auditRows(playerId)).toEqual([
      {
        kind: 'LEVEL_OVERRIDE_SET',
        actor: 'operator',
        reason: 'Suspected arbitrage, review pending',
        diff: [{ path: 'overrideLevel', before: null, after: 'BLOCKED' }],
      },
    ]);
    expect(await levelHistory(db.pool, playerId)).toEqual([
      {
        fromLevel: 'LOW',
        toLevel: 'BLOCKED',
        score: 0,
        cause: 'OVERRIDE_SET',
        actor: 'operator',
        reason: 'Suspected arbitrage, review pending',
      },
    ]);
    const next = await playBet(harness, playerId, { stake: '10.00', odds: ['2.00'] });
    expect(next).toMatchObject({ riskLevel: 'BLOCKED', reasonCodes: ['PLAYER_BLOCKED'] });
  });

  it('wins over the score level, and score recomputation never undoes it', async () => {
    const playerId = await richPlayer(db.pool, 'sticky');
    await harness.overrides.setOverride(command(playerId, { level: 'MEDIUM' }));
    // A burst that alone would make the score level MEDIUM, then quiet bets: the override stays.
    const burst = Array.from({ length: 20 }, (): ProfileBet => ({
      stake: '1.00',
      odds: ['1.90'],
      gapMs: 300,
    }));
    await playBets(harness, playerId, burst);
    await playBet(harness, playerId, { stake: '1.00', odds: ['1.90'], gapMs: 60 * 60_000 });
    const risk = await storedRisk(db.pool, playerId);
    expect(risk).toMatchObject({ overrideLevel: 'MEDIUM', effectiveLevel: 'MEDIUM' });
    const next = await playBet(harness, playerId, { stake: '250.01', odds: ['2.00'] });
    expect(next).toMatchObject({ riskLevel: 'MEDIUM', reasonCodes: ['STAKE_ABOVE_MAX'] });
  });
});

describe('spec 002 CA-8: clearing and refusing an override', () => {
  it('clearing it (level null) returns to the score level on the next bet, audited', async () => {
    const playerId = await richPlayer(db.pool, 'clear');
    await harness.overrides.setOverride(command(playerId, { level: 'BLOCKED' }));
    const cleared = await harness.overrides.setOverride(
      command(playerId, { level: null, reason: 'Review done, player is fine' }),
    );
    expect(cleared).toMatchObject({ kind: 'APPLIED', level: 'LOW' });
    const next = await playBet(harness, playerId, { stake: '10.00', odds: ['2.00'] });
    expect(next).toMatchObject({ riskLevel: 'LOW', decision: 'ACCEPTED' });
    expect((await auditRows(playerId)).map((row) => [row.kind, row.diff])).toEqual([
      ['LEVEL_OVERRIDE_SET', [{ path: 'overrideLevel', before: null, after: 'BLOCKED' }]],
      ['LEVEL_OVERRIDE_CLEARED', [{ path: 'overrideLevel', before: 'BLOCKED', after: null }]],
    ]);
    expect((await levelHistory(db.pool, playerId)).map((row) => row.cause)).toEqual([
      'OVERRIDE_SET',
      'OVERRIDE_CLEARED',
    ]);
  });

  it('requires a reason of 5 to 500 characters (blank padding does not count): nothing changes', async () => {
    const playerId = await richPlayer(db.pool, 'reason');
    for (const reason of ['', '    ', 'abc ', 'x'.repeat(501)]) {
      expect(await harness.overrides.setOverride(command(playerId, { reason }))).toMatchObject({
        kind: 'INVALID',
        issues: [{ path: 'reason' }],
      });
    }
    expect(await auditRows(playerId)).toEqual([]);
    expect(await levelHistory(db.pool, playerId)).toEqual([]);
    expect((await storedRisk(db.pool, playerId)).effectiveLevel).toBe('LOW');
  });

  it('only the operator role may override (deny by default); unknown players are NOT_FOUND', async () => {
    const playerId = await richPlayer(db.pool, 'role');
    const viewer = command(playerId, { actor: { username: 'viewer', role: 'viewer' } });
    expect(await harness.overrides.setOverride(viewer)).toEqual({ kind: 'FORBIDDEN' });
    expect(await auditRows(playerId)).toEqual([]);
    expect(await harness.overrides.setOverride(command('nobody-here'))).toEqual({
      kind: 'NOT_FOUND',
    });
  });
});
