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

  it('are a no-op when already applied', async () => {
    await migrate(db.url, 'up');
    expect(await tables()).toEqual(EXPECTED_TABLES);
  });
});
