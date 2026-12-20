import { describe, expect, it } from 'vitest';
import { useTestDatabase } from './test-database';

// T133 (D170): EXECUTE is deny by default. The catalogue is asked about every function of the
// schema, so a function added by a later migration is covered without touching this file.
const db = useTestDatabase();

const BACKOFFICE_ALLOWED = ['api_instances_connected', 'money_minor_of'];

/** Migrator-only helpers and one-off data jobs: the player path must not run them either. */
const APP_DENIED = [
  'apply_backoffice_grants',
  'convert_demo_currency',
  'count_decision',
  // T140: the reserve function of before the daily loss limit, kept only for the Down step.
  'decide_reserve_before_daily_loss',
  'mark_legacy_demo_bets',
  'provision_app_login',
  'provision_backoffice_login',
  'wallets_reconcile_ok',
];

async function functionsWhere(role: string, isExecutable: boolean): Promise<string[]> {
  const { rows } = await db.pool.query<{ name: string }>(
    `SELECT DISTINCT p.proname AS name
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND has_function_privilege($1, p.oid, 'EXECUTE') = $2
     ORDER BY 1`,
    [role, isExecutable],
  );
  return rows.map((row) => row.name);
}

describe('who may execute the functions of the schema', () => {
  it('the back-office role executes only the two helpers its screens need', async () => {
    expect(await functionsWhere('gannar_backoffice', true)).toEqual(BACKOFFICE_ALLOWED);
  });

  it('the player role executes everything but the migrator-only helpers', async () => {
    expect(await functionsWhere('gannar_app', false)).toEqual(APP_DENIED);
  });

  it('a function created by a later migration is closed to the back office, open to the app', async () => {
    await db.pool.query(
      'CREATE FUNCTION a_function_added_later() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$',
    );
    try {
      expect(await functionsWhere('gannar_backoffice', true)).toEqual(BACKOFFICE_ALLOWED);
      expect(await functionsWhere('gannar_app', true)).toContain('a_function_added_later');
    } finally {
      await db.pool.query('DROP FUNCTION a_function_added_later()');
    }
  });
});
