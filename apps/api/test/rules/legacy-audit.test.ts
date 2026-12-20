import { RuleChangeSchema } from 'contracts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RulesRepository } from '../../src/rules/rules.repository';
import { useTestDatabase } from '../db/test-database';

// The deployed history answered 500: the audit row written by the sharding script had a JSON Patch
// diff ({op, path, value}), not the contract's {path, before, after}, and one such row broke the list.
const db = useTestDatabase();
const SHARD_SCRIPT = path.join(__dirname, '../../db/ops/shard-event-liability.sql');

async function insertDiff(diff: unknown, reason: string): Promise<void> {
  await db.pool.query(
    `INSERT INTO rule_audit (kind, actor, reason, from_version, to_version, diff)
     VALUES ('RULESET_PUBLISHED', 'system', $1, 1, 1, $2::jsonb)`,
    [reason, JSON.stringify(diff)],
  );
}

async function everyChangeIsAnswerable(): Promise<void> {
  const changes = await new RulesRepository(db.pool).listChanges(50);
  expect(changes.length).toBeGreaterThan(0);
  for (const change of changes) expect(() => RuleChangeSchema.parse(change)).not.toThrow();
}

describe('the rule change history', () => {
  it('lists a row whose diff is a JSON Patch, as the deployed sharding script wrote it', async () => {
    await insertDiff([{ op: 'replace', path: '/eventLiabilityShards', value: 8 }], 'legacy patch');
    await everyChangeIsAnswerable();
    const [row] = await new RulesRepository(db.pool).listChanges(1);
    expect(row?.diff).toEqual([{ path: 'eventLiabilityShards', before: null, after: 8 }]);
  });

  it('lists rows whose diff entries lack before or after', async () => {
    await insertDiff(
      [
        { path: 'overrideLevel', after: 'HIGH' },
        { path: 'x', before: 1 },
      ],
      'missing sides',
    );
    await everyChangeIsAnswerable();
  });

  it('is written in the contract format by the sharding script itself', async () => {
    await db.pool.query(readFileSync(SHARD_SCRIPT, 'utf8'));
    const { rows } = await db.pool.query<{ diff: unknown }>(
      `SELECT diff FROM rule_audit WHERE reason LIKE 'T54%'`,
    );
    expect(rows[0]?.diff).toEqual([{ path: 'eventLiabilityShards', before: 1, after: 8 }]);
  });
});
