import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { useTestDatabase } from './test-database';

// Differential review of 83900ef..main: the upgrade of production applies the pending migrations
// in ONE transaction on a database that holds data (demo accounts, USD wallets, open bets). The
// empty-database run of prod-upgrade.test.ts cannot show what a migration does to those rows.
const db = useTestDatabase();
const LAST_IN_PRODUCTION = 1766016003100;
const HASH = "decode(repeat('ab', 32), 'hex')";
let productionDir: string | undefined;

afterAll(async () => {
  if (productionDir !== undefined) await rm(productionDir, { recursive: true, force: true });
});

async function bet(
  reserveId: string,
  eventIds: string[],
  state: 'RESERVED' | 'DEBITED' | 'SETTLED',
): Promise<void> {
  await db.pool.query(
    `INSERT INTO bets (reserve_id, player_id, state, currency, stake, potential_payout, event_ids,
                       liability_shard, is_live, selections, rule_set_version, expires_at,
                       debited_at, settle_result, settled_at, payout, created_at)
     VALUES ($1, 'player1', $2::bet_state, 'USD', 1000, 2500, $3, 0, false, '[]', 1,
             now() + interval '120 seconds',
             CASE WHEN $2::text IN ('DEBITED', 'SETTLED') THEN now() END,
             CASE WHEN $2::text = 'SETTLED' THEN 'LOST'::settle_result END,
             CASE WHEN $2::text = 'SETTLED' THEN now() END,
             CASE WHEN $2::text = 'SETTLED' THEN 0 END,
             now() - interval '10 minutes')`,
    [reserveId, state, eventIds],
  );
}

const WALLETS =
  'SELECT player_id, currency, balance, held, exposure FROM wallets ORDER BY player_id';
let walletsBefore: unknown[] = [];

/** The database as production had it: only the migrations up to LAST_IN_PRODUCTION, with bets on top. */
async function installProductionSchema(): Promise<void> {
  await migrate(db.url, 'down');
  productionDir = await mkdtemp(path.join(tmpdir(), 'gannar-prod-data-'));
  for (const file of (await readdir(MIGRATIONS_DIR)).sort()) {
    if (Number(file.slice(0, 13)) <= LAST_IN_PRODUCTION) {
      await copyFile(path.join(MIGRATIONS_DIR, file), path.join(productionDir, file));
    }
  }
  const { runner } = await import('node-pg-migrate');
  await runner({
    databaseUrl: db.url,
    dir: productionDir,
    direction: 'up',
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    singleTransaction: true,
    log: () => undefined,
  });
}

async function seedBets(): Promise<void> {
  // The accounts of 3000 exist (USD, 1000.00); open and settled bets sit on top of them.
  await db.pool.query(
    "UPDATE wallets SET balance = 99000, held = 1000, exposure = 1500 WHERE player_id = 'player1'",
  );
  await bet('open-reserved', ['LM-05'], 'RESERVED');
  await bet('open-debited', ['LM-07', 'LM-20'], 'DEBITED');
  await bet('old-settled', ['LM-05'], 'SETTLED');
  await bet('open-minted', ['M-0123456789ab'], 'DEBITED');
  await bet('open-foreign', ['event-1'], 'RESERVED');
}

beforeAll(async () => {
  await installProductionSchema();
  await seedBets();
  walletsBefore = (await db.pool.query(WALLETS)).rows;
  await expect(migrate(db.url, 'up')).resolves.toBeUndefined();
}, 60_000);

describe('upgrading a production database that holds data', () => {
  it('marks the open catalogue bets and leaves the money alone', async () => {
    const marked = await db.pool.query<{ reserve_id: string }>(
      'SELECT reserve_id FROM prefixture_bets ORDER BY reserve_id',
    );
    expect(marked.rows.map((row) => row.reserve_id)).toEqual(['open-debited', 'open-reserved']);
    expect((await db.pool.query(WALLETS)).rows).toEqual(walletsBefore);
  });

  it('closes every bet that was there on a previous schedule, the finished ones too (T109)', async () => {
    const instances = await db.pool.query<{ marked: string; frozen: string; current: string }>(
      `SELECT bet_event_instance(b, 'LM-05')::text AS marked,
              prefixture_event_instance('LM-05', b.created_at)::text AS frozen,
              demo_event_instance('LM-05', b.created_at)::text AS current
       FROM bets b WHERE reserve_id = $1`,
      ['open-reserved'],
    );
    expect(instances.rows[0]?.marked).toBe(instances.rows[0]?.frozen);
    expect(instances.rows[0]?.frozen).not.toBe(instances.rows[0]?.current);
    // Settled before 4100, so not in prefixture_bets: it keeps the schedule production has today.
    const finished = await db.pool.query<{ used: string; previous: string }>(
      `SELECT bet_event_instance(b, 'LM-05')::text AS used,
              prelive_event_instance('LM-05', b.created_at)::text AS previous
       FROM bets b WHERE reserve_id = $1`,
      ['old-settled'],
    );
    expect(finished.rows[0]?.used).toBe(finished.rows[0]?.previous);
  });

  it('accepts the label added by 4200 once the upgrade has committed, and the API role reads it all', async () => {
    // A kept refusal is a record, not a verdict on the key.
    await db.pool.query(
      `INSERT INTO operations (operation, reserve_id, payload_hash, http_status, response)
       VALUES ('SETTLE', 'open-debited', ${HASH}, 202, '{}')`,
    );
    await db.pool.query(
      `INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
       VALUES ('SETTLE', 'open-debited', '{}', ${HASH}, 'REFUSED_RESULT', now())`,
    );
    const claim = await db.pool.query<{ claim: { kind: string } }>(
      `SELECT claim_operation('SETTLE', 'open-debited', ${HASH}) AS claim`,
    );
    expect(claim.rows[0]?.claim.kind).toBe('REPLAY');

    const client = await db.pool.connect();
    try {
      await client.query('SET ROLE gannar_app');
      const { rows } = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM bets b WHERE bet_event_instance(b, 'LM-05') IS NOT NULL`,
      );
      expect(rows[0]?.count).toBe('5');
    } finally {
      await client.query('RESET ROLE');
      client.release();
    }
  });
});
