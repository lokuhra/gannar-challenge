import { describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

const EXPECTED_TABLES = [
  'bets',
  'closed_events',
  'currency_conversions',
  'dead_letters',
  'decisions',
  'event_liability',
  'inbox_events',
  'ledger',
  'legacy_bets',
  'login_rate_windows',
  'operations',
  'operators',
  'player_daily_loss',
  'player_decision_count',
  'player_level_history',
  'player_revoked_tokens',
  'player_risk',
  'players',
  'prefixture_bets',
  'prelive_bets',
  'risk_outbox',
  'risk_outbox_dead',
  'rule_audit',
  'rule_sets',
  'sessions',
  'tombstones',
  'wallets',
];

async function tables(): Promise<string[]> {
  const { rows } = await db.pool.query<{ name: string }>(
    `SELECT table_name AS name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'pgmigrations'
     ORDER BY table_name`,
  );
  return rows.map((row) => row.name);
}

describe('migrations', () => {
  it('create every table of the plan', async () => {
    expect(await tables()).toEqual(EXPECTED_TABLES);
  });

  it('are reversible and re-runnable', async () => {
    await migrate(db.url, 'down');
    expect(await tables()).toEqual([]);
    await migrate(db.url, 'up');
    expect(await tables()).toEqual(EXPECTED_TABLES);
  });

  // T140: only the function in use is executable by the app, on the way down too.
  it('leave gannar_app a reserve function after the daily loss limit is undone and redone', async () => {
    const executable = async (): Promise<string[]> => {
      const { rows } = await db.pool.query<{ name: string }>(
        `SELECT proname AS name FROM pg_proc
         WHERE proname LIKE 'decide_reserve%' AND has_function_privilege('gannar_app', oid, 'EXECUTE')
         ORDER BY 1`,
      );
      return rows.map((row) => row.name);
    };
    // Every migration from the daily loss limit on, so its own Down step runs.
    const { rows } = await db.pool.query<{ steps: number }>(
      `SELECT count(*)::int AS steps FROM pgmigrations
       WHERE id >= (SELECT id FROM pgmigrations WHERE name = '1766016009000_daily-loss-limit')`,
    );
    await migrate(db.url, 'down', rows[0]?.steps);
    expect(await tables()).not.toContain('player_daily_loss');
    expect(await executable()).toEqual(['decide_reserve']);
    await migrate(db.url, 'up');
    expect(await executable()).toEqual(['decide_reserve']);
  });

  it('are a no-op when already applied', async () => {
    await migrate(db.url, 'up');
    expect(await tables()).toEqual(EXPECTED_TABLES);
  });
});
