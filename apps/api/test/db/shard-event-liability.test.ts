import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { useTestDatabase } from './test-database';

// T54 (D142): the operations script that shards the event liability counter on a running system.
const db = useTestDatabase();
const SCRIPT = path.join(__dirname, '../../db/ops/shard-event-liability.sql');
const run = (): Promise<unknown> => db.pool.query(readFileSync(SCRIPT, 'utf8'));
const shards = async (): Promise<number> => {
  const { rows } = await db.pool.query<{ k: number }>(
    `SELECT (rules ->> 'eventLiabilityShards')::int AS k FROM active_rule_set`,
  );
  return rows[0]?.k ?? 0;
};

describe('shard-event-liability.sql', () => {
  it('stops and changes nothing when an event counter holds more than its new share', async () => {
    await db.pool.query(
      `INSERT INTO event_liability (event_id, shard, used) VALUES ('E-HOT', 0, 200000000)`,
    );
    await expect(run()).rejects.toThrow(/cannot shard event liability/);
    expect(await shards()).toBe(1);
    await db.pool.query(`DELETE FROM event_liability WHERE event_id = 'E-HOT'`);
  });

  it('publishes K = 8 as a new audited version, and a second run does nothing', async () => {
    const before = await db.pool.query<{ version: number }>('SELECT version FROM active_rule_set');
    await run();
    expect(await shards()).toBe(8);
    const after = await db.pool.query<{ version: number }>('SELECT version FROM active_rule_set');
    expect(after.rows[0]?.version).toBe((before.rows[0]?.version ?? 0) + 1);
    const audit = await db.pool.query(
      `SELECT 1 FROM rule_audit WHERE kind = 'RULESET_PUBLISHED' AND reason LIKE 'T54%'`,
    );
    expect(audit.rows).toHaveLength(1);
    await run();
    const again = await db.pool.query<{ version: number }>('SELECT version FROM active_rule_set');
    expect(again.rows[0]?.version).toBe(after.rows[0]?.version);
  });
});
