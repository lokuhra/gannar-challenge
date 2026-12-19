import type { DemoBet, DemoPlayer } from 'contracts';
import { DemoProfileSchema } from 'contracts';
import type { Pool } from 'pg';
import type { Balance, CreateDemoPlayersRequest } from 'contracts';
import { formatMoney } from 'contracts';

type NewPlayer = CreateDemoPlayersRequest['players'][number];

interface PlayerRow {
  player_id: string;
  display_name: string;
  profile: string | null;
  currency: string;
  balance: string;
  held: string;
}

const DEFAULT_PROFILE = 'casual';
const LIST_LIMIT = 1000;

const SELECT_PLAYERS = `
  SELECT p.player_id, p.display_name, p.profile, w.currency, w.balance::text AS balance,
         w.held::text AS held
  FROM players p JOIN wallets w USING (player_id)`;

function balanceOf(row: PlayerRow): Balance {
  const total = BigInt(row.balance);
  const held = BigInt(row.held);
  return {
    playerId: row.player_id,
    currency: row.currency,
    total: formatMoney(total),
    held: formatMoney(held),
    available: formatMoney(total - held),
  };
}

interface BetRow {
  reserve_id: string;
  state: DemoBet['state'];
  currency: string;
  stake: string;
  potential_payout: string;
  payout: string | null;
  settle_result: DemoBet['settleResult'];
  selections: DemoBet['selections'];
  created_at: Date;
}

function toDemoBet(row: BetRow): DemoBet {
  return {
    reserveId: row.reserve_id,
    state: row.state,
    currency: row.currency,
    stake: formatMoney(BigInt(row.stake)),
    potentialPayout: formatMoney(BigInt(row.potential_payout)),
    payout: row.payout === null ? null : formatMoney(BigInt(row.payout)),
    settleResult: row.settle_result,
    selections: row.selections,
    createdAt: row.created_at.toISOString(),
  };
}

function toDemoPlayer(row: PlayerRow): DemoPlayer {
  return {
    playerId: row.player_id,
    displayName: row.display_name,
    profile: DemoProfileSchema.parse(row.profile ?? DEFAULT_PROFILE),
    balance: balanceOf(row),
  };
}

/** Demo players and their wallets. Plain SQL, no money logic: opening balances only (D108). */
export class DemoRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * Creates the missing players with their wallet in one transaction. Existing ids are left
   * unchanged (`ON CONFLICT DO NOTHING`), so a retry or a race never duplicates or overwrites.
   * Returns every requested player in request order.
   */
  async createPlayers(players: readonly NewPlayer[]): Promise<DemoPlayer[]> {
    const unique = [...new Map(players.map((player) => [player.playerId, player])).values()];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Sorted ids give every concurrent creator the same lock order (no deadlocks).
      for (const player of [...unique].sort((a, b) => (a.playerId < b.playerId ? -1 : 1))) {
        const inserted = await client.query(
          `INSERT INTO players (player_id, display_name, profile) VALUES ($1, $2, $3)
           ON CONFLICT (player_id) DO NOTHING`,
          [player.playerId, player.displayName, player.profile ?? null],
        );
        if ((inserted.rowCount ?? 0) === 1) {
          const minor = BigInt(player.openingBalance.replace('.', '')).toString();
          await client.query(
            `INSERT INTO wallets (player_id, currency, opening_balance, balance)
             VALUES ($1, $2, $3::bigint, $3::bigint)`,
            [player.playerId, player.currency, minor],
          );
        }
      }
      const { rows } = await client.query<PlayerRow>(
        `${SELECT_PLAYERS} WHERE p.player_id = ANY($1::text[])`,
        [unique.map((player) => player.playerId)],
      );
      await client.query('COMMIT');
      const byId = new Map(rows.map((row) => [row.player_id, toDemoPlayer(row)]));
      return unique.flatMap((player) => byId.get(player.playerId) ?? []);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listPlayers(): Promise<DemoPlayer[]> {
    const { rows } = await this.pool.query<PlayerRow>(
      `${SELECT_PLAYERS} ORDER BY p.created_at, p.player_id LIMIT ${String(LIST_LIMIT)}`,
    );
    return rows.map(toDemoPlayer);
  }

  async findWallet(playerId: string): Promise<Balance | null> {
    const { rows } = await this.pool.query<PlayerRow>(`${SELECT_PLAYERS} WHERE p.player_id = $1`, [
      playerId,
    ]);
    const row = rows[0];
    return row === undefined ? null : balanceOf(row);
  }

  /** The latest bets of one player, newest first; null when the player does not exist. */
  async listBets(playerId: string, limit: number): Promise<DemoBet[] | null> {
    if ((await this.findWallet(playerId)) === null) return null;
    const { rows } = await this.pool.query<BetRow>(
      `SELECT reserve_id, state, currency, stake::text, potential_payout::text, payout::text,
              settle_result, selections, created_at
       FROM bets WHERE player_id = $1 ORDER BY created_at DESC, reserve_id DESC LIMIT $2`,
      [playerId, limit],
    );
    return rows.map(toDemoBet);
  }

  /** One bet of one player (the instance of a match is the one of its `createdAt`); null when it is not theirs. */
  async findBet(playerId: string, reserveId: string): Promise<DemoBet | null> {
    const { rows } = await this.pool.query<BetRow>(
      `SELECT reserve_id, state, currency, stake::text, potential_payout::text, payout::text,
              settle_result, selections, created_at
       FROM bets WHERE reserve_id = $1 AND player_id = $2`,
      [reserveId, playerId],
    );
    const row = rows[0];
    return row === undefined ? null : toDemoBet(row);
  }

  /** True for a bet with an `LM-` leg open when the fixture schedule was deployed (D146). */
  async isPrefixtureBet(reserveId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM prefixture_bets WHERE reserve_id = $1',
      [reserveId],
    );
    return (rowCount ?? 0) > 0;
  }

  /** True for a demo bet open when the 12-hour schedule was deployed (D161). */
  async isPreliveBet(reserveId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM prelive_bets WHERE reserve_id = $1', [
      reserveId,
    ]);
    return (rowCount ?? 0) > 0;
  }

  /** True for a bet that was open when T47c was deployed: it settles as 18de93a would have (legacy_bets). */
  async isLegacyBet(reserveId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM legacy_bets WHERE reserve_id = $1', [
      reserveId,
    ]);
    return (rowCount ?? 0) > 0;
  }

  /** The fixed demo account of this username (only players with a password hash can log in), or null. */
  async findLoginAccount(username: string): Promise<LoginAccount | null> {
    const { rows } = await this.pool.query<{
      player_id: string;
      display_name: string;
      password_hash: string;
      token_version: number;
    }>(
      `SELECT player_id, display_name, password_hash, token_version
         FROM players WHERE player_id = $1 AND password_hash IS NOT NULL`,
      [username.toLowerCase()],
    );
    const row = rows[0];
    if (row === undefined) return null;
    return {
      playerId: row.player_id,
      displayName: row.display_name,
      passwordHash: row.password_hash,
      tokenVersion: row.token_version,
    };
  }

  /**
   * The version a session token must carry now, and whether this very token (`jti`) was revoked; null when the
   * player does not exist. One query, so the check costs the same with or without the revocation list.
   */
  async authState(
    playerId: string,
    jti: string | undefined,
  ): Promise<{ tokenVersion: number; isRevoked: boolean } | null> {
    const { rows } = await this.pool.query<{ token_version: number; is_revoked: boolean }>(
      `SELECT p.token_version,
              coalesce($2::text IS NOT NULL AND EXISTS (
                SELECT 1 FROM player_revoked_tokens r
                 WHERE r.player_id = p.player_id AND r.jti = $2 AND r.expires_at > now()), false) AS is_revoked
         FROM players p WHERE p.player_id = $1`,
      [playerId, jti ?? null],
    );
    const row = rows[0];
    return row === undefined
      ? null
      : { tokenVersion: row.token_version, isRevoked: row.is_revoked };
  }

  /** Revokes one session token until it would have expired; also forgets the expired ones. False for an unknown player. */
  async revokeToken(
    playerId: string,
    jti: string,
    expiresAt: Date,
    minimumSeconds: number,
  ): Promise<boolean> {
    if (!(await this.tokenExists(playerId))) return false;
    // The expiry is the later of what the caller says and now + the longest a token can live (plus skew), by
    // the database clock: a wrong or hostile value can never make a revocation shorter than the token.
    await this.pool.query(
      `INSERT INTO player_revoked_tokens (player_id, jti, expires_at)
       VALUES ($1, $2, greatest($3::timestamptz, now() + $4 * interval '1 second'))
       ON CONFLICT (player_id, jti) DO NOTHING`,
      [playerId, jti, expiresAt, minimumSeconds],
    );
    await this.pool.query(
      `DELETE FROM player_revoked_tokens WHERE (player_id, jti) IN (
         SELECT player_id, jti FROM player_revoked_tokens WHERE expires_at <= now()
          LIMIT 100 FOR UPDATE SKIP LOCKED)`,
    );
    return true;
  }

  private async tokenExists(playerId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM players WHERE player_id = $1', [
      playerId,
    ]);
    return (rowCount ?? 0) > 0;
  }

  /** `demo_topup` (migration 1766016003100): the decision and the ledger credit happen under the wallet lock. */
  async topUp(
    playerId: string,
    key: string,
    rules: { thresholdMinor: bigint; targetMinor: bigint; cooldownSeconds: number },
  ): Promise<{
    outcome: string;
    amount: bigint;
    balance: bigint;
    held: bigint;
    retryAfterSeconds: number;
  } | null> {
    const { rows } = await this.pool.query<{
      outcome: string;
      amount: string;
      balance: string;
      held: string;
      retry_after_seconds: number;
    }>(
      'SELECT outcome, amount::text, balance::text, held::text, retry_after_seconds FROM demo_topup($1, $2, $3::bigint, $4::bigint, $5::int)',
      [
        playerId,
        key,
        rules.thresholdMinor.toString(),
        rules.targetMinor.toString(),
        rules.cooldownSeconds,
      ],
    );
    const row = rows[0];
    if (row === undefined || row.outcome === 'UNKNOWN') return null;
    return {
      outcome: row.outcome,
      amount: BigInt(row.amount),
      balance: BigInt(row.balance),
      held: BigInt(row.held),
      retryAfterSeconds: row.retry_after_seconds,
    };
  }

  /** Raises the version by one (logout): atomic, so two logouts never share a number. False when unknown. */
  async bumpTokenVersion(playerId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'UPDATE players SET token_version = token_version + 1 WHERE player_id = $1',
      [playerId],
    );
    return (rowCount ?? 0) > 0;
  }
}

export interface LoginAccount {
  playerId: string;
  displayName: string;
  passwordHash: string;
  tokenVersion: number;
}
