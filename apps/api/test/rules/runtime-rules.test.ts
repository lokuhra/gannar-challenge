import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuleSetCache } from '../../src/rules/rule-set.cache';
import { RulesService } from '../../src/rules/rules.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { postWallet, startApi } from '../idempotency/http-app';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest } from '../wallet/reserve-helpers';
import { OPERATOR, ruleSetWith, waitFor } from './rule-set-fixtures';

/**
 * spec 002 CA-6: publishing a rule set changes the decisions of the next request without a
 * restart, on every instance; version and reason are audited; invalid sets are rejected.
 * Two full API instances (each with its own pool, cache and listener) share one database.
 */
const db = useTestDatabase();
useReconciliation(db);

/** NOTIFY reaches the other instance in milliseconds; far below the 5 s poll fallback. */
const NOTIFY_BOUND_MS = 1_500;
const PLAYER_ID = 'P-rules-1';

let instanceA: NestFastifyApplication;
let instanceB: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, PLAYER_ID, 1_000_000n);
  instanceA = await startApi(db.url);
  instanceB = await startApi(db.url);
});

afterAll(async () => {
  await instanceA.close();
  await instanceB.close();
});

async function reserveOn(
  instance: NestFastifyApplication,
  stake: string,
): Promise<{
  reserveId: string;
  decision: unknown;
  reasonCodes: unknown;
  ruleSetVersion: unknown;
}> {
  const request = reserveRequest({ playerId: PLAYER_ID, stake });
  const answer = await postWallet(instance, 'reserve', request);
  expect(answer.status).toBe(200);
  return {
    reserveId: request.reserveId,
    decision: answer.body.decision,
    reasonCodes: answer.body.reasonCodes,
    ruleSetVersion: answer.body.ruleSetVersion,
  };
}

async function storedVersionOf(reserveId: string): Promise<number | undefined> {
  const { rows } = await db.pool.query<{ rule_set_version: number }>(
    'SELECT rule_set_version FROM decisions WHERE reserve_id = $1',
    [reserveId],
  );
  return rows[0]?.rule_set_version;
}

describe('CA-6 runtime rule sets across instances', () => {
  it('a publication on one instance changes the next decision on both, and each decision stores its version', async () => {
    const before = await reserveOn(instanceB, '300.00');
    expect(before).toMatchObject({ decision: 'ACCEPTED', ruleSetVersion: 1 });
    expect(await storedVersionOf(before.reserveId)).toBe(1);

    const outcome = await instanceA.get(RulesService).publish({
      actor: OPERATOR,
      baseVersion: 1,
      rules: ruleSetWith((r) => (r.limits.maxStake = { base: '200.00', live: '100.00' })),
      reason: 'Halve the max stake for the derby',
    });
    expect(outcome.kind).toBe('PUBLISHED');

    // Publishing instance: the very next request, no wait.
    const onA = await reserveOn(instanceA, '300.00');
    expect(onA).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: ['STAKE_ABOVE_MAX'],
      ruleSetVersion: 2,
    });

    // Other instance: no restart, refreshed by NOTIFY.
    await waitFor(() => instanceB.get(RuleSetCache).version === 2, NOTIFY_BOUND_MS);
    const onB = await reserveOn(instanceB, '300.00');
    expect(onB).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: ['STAKE_ABOVE_MAX'],
      ruleSetVersion: 2,
    });
    const smaller = await reserveOn(instanceB, '150.00');
    expect(smaller).toMatchObject({ decision: 'ACCEPTED', ruleSetVersion: 2 });

    expect(await storedVersionOf(onA.reserveId)).toBe(2);
    expect(await storedVersionOf(onB.reserveId)).toBe(2);
    expect(await storedVersionOf(smaller.reserveId)).toBe(2);
  });

  it('audits the publication with its version, actor and reason', async () => {
    const history = await instanceB.get(RulesService).history({ limit: 10 });
    expect(history.items[0]).toMatchObject({
      kind: 'RULESET_PUBLISHED',
      actor: 'operator',
      reason: 'Halve the max stake for the derby',
      fromVersion: 1,
      toVersion: 2,
      diff: [
        { path: 'limits.maxStake.base', before: '500.00', after: '200.00' },
        { path: 'limits.maxStake.live', before: '250.00', after: '100.00' },
      ],
    });
  });

  it('rejects an invalid set and leaves every instance on the active version', async () => {
    const outcome = await instanceA.get(RulesService).publish({
      actor: OPERATOR,
      baseVersion: 2,
      rules: ruleSetWith((r) => (r.levelThresholds = { MEDIUM: 60, HIGH: 50, BLOCKED: 75 })),
      reason: 'Thresholds out of order',
    });
    expect(outcome.kind).toBe('INVALID');
    expect(instanceA.get(RuleSetCache).version).toBe(2);
    expect(instanceB.get(RuleSetCache).version).toBe(2);
    expect(await reserveOn(instanceB, '300.00')).toMatchObject({ ruleSetVersion: 2 });
  });
});
