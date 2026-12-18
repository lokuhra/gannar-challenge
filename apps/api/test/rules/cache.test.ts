import { afterEach, describe, expect, it } from 'vitest';
import { RULE_SET_POLL_INTERVAL_MS, RuleSetCache } from '../../src/rules/rule-set.cache';
import { useTestDatabase } from '../db/test-database';
import { ruleSetWith, waitFor } from './rule-set-fixtures';

const db = useTestDatabase();
const caches: RuleSetCache[] = [];

/** A NOTIFY travels in milliseconds; this bound is far below the 5 s poll, so only NOTIFY meets it. */
const NOTIFY_BOUND_MS = 1_500;

afterEach(async () => {
  await Promise.all(caches.splice(0).map((cache) => cache.stop()));
});

async function startedCache(
  options: ConstructorParameters<typeof RuleSetCache>[1],
): Promise<RuleSetCache> {
  const cache = new RuleSetCache(db.pool, options);
  caches.push(cache);
  await cache.start();
  return cache;
}

async function latestVersion(): Promise<number> {
  const { rows } = await db.pool.query<{ version: number }>(
    'SELECT max(version) AS version FROM rule_sets',
  );
  return rows[0]?.version ?? 0;
}

/** Inserts the next version directly in SQL, as another replica's publication would. */
async function insertNextVersion(): Promise<number> {
  const next = (await latestVersion()) + 1;
  const rules = ruleSetWith((r) => (r.holdTtlSeconds = 100 + next));
  await db.pool.query(
    `INSERT INTO rule_sets (version, rules, published_by, reason) VALUES ($1, $2, 'other-replica', 'test')`,
    [next, JSON.stringify(rules)],
  );
  return next;
}

async function listenerPids(): Promise<number[]> {
  const { rows } = await db.pool.query<{ pid: number }>(
    `SELECT pid FROM pg_stat_activity
     WHERE datname = current_database() AND query = 'LISTEN rule_set_published'`,
  );
  return rows.map((row) => row.pid);
}

describe('rule set cache (spec 002: in-memory, LISTEN/NOTIFY plus 5 s poll fallback)', () => {
  it('polls every 5 seconds by default', () => {
    expect(RULE_SET_POLL_INTERVAL_MS).toBe(5_000);
  });

  it('loads the active version on start and serves it from memory', async () => {
    const cache = await startedCache({ pollIntervalMs: RULE_SET_POLL_INTERVAL_MS });
    const active = await latestVersion();
    expect(cache.version).toBe(active);
    const current = await cache.current();
    expect(current.version).toBe(active);
    expect(await cache.current()).toBe(current);
  });

  it('refreshes through NOTIFY well before the poll would', async () => {
    const cache = await startedCache({ pollIntervalMs: 60_000 });
    const next = await insertNextVersion();
    await waitFor(() => cache.version === next, NOTIFY_BOUND_MS);
    const current = await cache.current();
    expect(current.version).toBe(next);
    expect(current.rules.holdTtlSeconds).toBe(100 + next);
  });

  it('refreshes through the poll when NOTIFY is not available', async () => {
    const cache = await startedCache({ isListening: false, pollIntervalMs: 200 });
    const next = await insertNextVersion();
    const elapsed = await waitFor(() => cache.version === next, 2_000);
    expect(elapsed).toBeLessThan(2_000);
    expect((await cache.current()).version).toBe(next);
  });

  it('does not refresh without NOTIFY before the poll interval', async () => {
    const cache = await startedCache({ isListening: false, pollIntervalMs: 60_000 });
    const before = cache.version;
    await insertNextVersion();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(cache.version).toBe(before);
  });
});

describe('rule set cache listener lifecycle', () => {
  it('reconnects its listener after the connection is killed and catches up', async () => {
    const cache = await startedCache({ pollIntervalMs: 60_000, reconnectDelayMs: 100 });
    await waitFor(() => cache.isListening, NOTIFY_BOUND_MS);
    const [pid] = await listenerPids();
    expect(pid).toBeDefined();
    await db.pool.query('SELECT pg_terminate_backend($1)', [pid]);
    await waitFor(() => !cache.isListening, NOTIFY_BOUND_MS);
    const missed = await insertNextVersion();
    await waitFor(() => cache.version === missed, 3_000);
    await waitFor(() => cache.isListening, 3_000);
    const next = await insertNextVersion();
    await waitFor(() => cache.version === next, NOTIFY_BOUND_MS);
  });

  it('never goes back to an older version', async () => {
    const cache = await startedCache({ isListening: false, pollIntervalMs: 60_000 });
    const current = await cache.current();
    cache.accept({ version: current.version - 1, rules: current.rules });
    expect(cache.version).toBe(current.version);
  });

  it('releases its listener connection on stop', async () => {
    const cache = await startedCache({ pollIntervalMs: 60_000 });
    await waitFor(() => cache.isListening, NOTIFY_BOUND_MS);
    const before = (await listenerPids()).length;
    await cache.stop();
    expect(cache.isListening).toBe(false);
    await waitFor(async () => (await listenerPids()).length === before - 1, NOTIFY_BOUND_MS);
  });
});
