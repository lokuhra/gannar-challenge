import { readdirSync } from 'node:fs';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { useTestDatabase } from './test-database';

// T55a: the migration that seeds player1..player5 must not leave an account without a password silently.
const db = useTestDatabase({ keepDemoAccounts: true });
let client: Client;
/** How many migrations to revert to be back before `1766016003000`, however many came after it. */
const SINCE_ACCOUNTS = readdirSync(MIGRATIONS_DIR).filter((file) => file >= '1766016003000').length;

beforeAll(async () => {
  client = new Client({ connectionString: db.url });
  await client.connect();
});
afterAll(async () => {
  await client.end();
});

describe('migration demo-player-accounts', () => {
  it('fails loudly when player1 already exists without a password hash', async () => {
    // back to before the accounts, then a player of the same id made by something else
    await migrate(db.url, 'down', SINCE_ACCOUNTS);
    await client.query(
      "INSERT INTO players (player_id, display_name, profile) VALUES ('player1', 'Squatter', 'casual')",
    );
    await expect(migrate(db.url, 'up')).rejects.toThrow(/player1/);
    const { rows } = await client.query(
      "SELECT display_name FROM players WHERE player_id = 'player1'",
    );
    expect(rows).toEqual([{ display_name: 'Squatter' }]);
  });

  it('seeds the five accounts on a clean database', async () => {
    await client.query("DELETE FROM players WHERE player_id = 'player1'");
    await migrate(db.url, 'up');
    const { rows } = await client.query(
      'SELECT count(*)::int AS n FROM players WHERE password_hash IS NOT NULL',
    );
    expect(rows[0]).toEqual({ n: 5 });
  });
});
