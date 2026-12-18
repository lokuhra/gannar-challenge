import type { Pool } from 'pg';

/** PostgreSQL SQLSTATE codes the constraint tests expect. */
export const PG = {
  checkViolation: '23514',
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  notNullViolation: '23502',
  invalidTextRepresentation: '22P02',
  raiseException: 'P0001',
} as const;

/** Creates a player with a USD wallet whose opening balance is `balanceMinor` cents. */
export async function createPlayer(
  pool: Pool,
  playerId: string,
  balanceMinor = 10_000n,
): Promise<void> {
  await pool.query('INSERT INTO players (player_id, display_name) VALUES ($1, $2)', [
    playerId,
    playerId,
  ]);
  await pool.query(
    `INSERT INTO wallets (player_id, currency, opening_balance, balance)
     VALUES ($1, 'USD', $2, $3)`,
    [playerId, balanceMinor.toString(), balanceMinor.toString()],
  );
}

export interface BetFixture {
  reserveId: string;
  playerId: string;
  stake: bigint;
  potentialPayout: bigint;
  eventIds?: readonly string[];
  shard?: number;
}

/** Inserts a RESERVED bet under rule set v1 (expires in 120 s). */
export async function createBet(pool: Pool, bet: BetFixture): Promise<void> {
  await pool.query(
    `INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids,
                       liability_shard, is_live, selections, rule_set_version, expires_at)
     VALUES ($1, $2, 'USD', $3, $4, $5, $6, false, '[]', 1, now() + interval '120 seconds')`,
    [
      bet.reserveId,
      bet.playerId,
      bet.stake.toString(),
      bet.potentialPayout.toString(),
      bet.eventIds ?? ['event-1'],
      bet.shard ?? 0,
    ],
  );
}

/** Values of a PostgreSQL enum type, in declaration order. */
export async function enumValues(pool: Pool, typeName: string): Promise<string[]> {
  const result = await pool.query<{ value: string }>(
    `SELECT e.enumlabel AS value FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = $1 ORDER BY e.enumsortorder`,
    [typeName],
  );
  return result.rows.map((row) => row.value);
}

/** 32 bytes, the size of a SHA-256 payload hash. */
export const HASH_A = Buffer.alloc(32, 1);
export const HASH_B = Buffer.alloc(32, 2);
