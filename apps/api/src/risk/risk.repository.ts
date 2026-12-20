import type { RiskLevel, SettleResult, SignalValue } from 'contracts';
import type { Pool, PoolClient, QueryResult } from 'pg';
import type { RiskCounters, SettlementObservation } from './risk-counters';

/** `player_risk` row as read under its row lock (counters not yet validated). */
export interface PlayerRiskRow {
  readonly score: number;
  readonly level: RiskLevel;
  readonly belowThresholdSince: Date | null;
  readonly overrideLevel: RiskLevel | null;
  readonly counters: unknown;
}

/** New score state of a player after one event. */
export interface ScoreUpdate {
  readonly playerId: string;
  readonly score: number;
  readonly level: RiskLevel;
  readonly belowThresholdSince: Date | null;
  readonly counters: RiskCounters;
  readonly signals: readonly SignalValue[];
  readonly at: Date;
}

/** One `player_level_history` row (append-only). */
export interface LevelHistoryEntry {
  readonly playerId: string;
  readonly fromLevel: RiskLevel;
  readonly toLevel: RiskLevel;
  readonly score: number;
  readonly cause: 'SCORE' | 'COOLDOWN' | 'OVERRIDE_SET' | 'OVERRIDE_CLEARED';
  readonly actor: string | null;
  readonly reason: string | null;
  readonly at: Date;
}

/** An operator override (level null clears it) and the override it replaces, for the audit. */
export interface OverrideChange {
  readonly playerId: string;
  readonly level: RiskLevel | null;
  readonly previousLevel: RiskLevel | null;
  readonly actor: string;
  readonly reason: string;
  readonly at: Date;
}

interface RiskRow {
  score: number;
  level: RiskLevel;
  below_threshold_since: Date | null;
  override_level: RiskLevel | null;
  counters: unknown;
}

/** The row of `risk_open`: the event, the locked risk row and the settlement to count. */
interface OpenRow extends OutboxRow, RiskRow {
  has_player: boolean;
  stake: string | null;
  payout: string | null;
  settle_result: SettleResult | null;
}

/** An event claimed in the running transaction. */
export interface ClaimedEvent {
  readonly event: OutboxEvent;
  /** The locked risk row; undefined when the player does not exist. */
  readonly player: PlayerRiskRow | undefined;
  /** SETTLE: the bet's result. RESERVE: a settle that arrived before it and is already applied. */
  readonly settlement: SettlementObservation | undefined;
}

/** What one event writes: the new score state and, when the level changed, its history row. */
export interface RiskWrite {
  readonly update: ScoreUpdate;
  readonly history: LevelHistoryEntry | undefined;
}

/**
 * Locks (creating it on first use) the risk row of an existing player: one statement, so the
 * read-modify-write of the counters is serialised per player across replicas. No row is returned
 * for an unknown player.
 */
const LOCK_SQL = `
  INSERT INTO player_risk (player_id)
  SELECT $1::text WHERE EXISTS (SELECT 1 FROM players WHERE player_id = $1::text)
  ON CONFLICT (player_id) DO UPDATE SET player_id = EXCLUDED.player_id
  RETURNING score, level, below_threshold_since, override_level, counters`;

/** One pending risk event: written by `wallet_reserve` / `wallet_settle` in the money transaction. */
export interface OutboxEvent {
  readonly kind: 'RESERVE' | 'SETTLE';
  readonly reserveId: string;
  readonly playerId: string;
  /** RESERVE: `{stakeMinor, isLive, odds[], reasonCodes[]}`; SETTLE: `{}` (read from the bet). */
  readonly payload: unknown;
  /** The database time of the money transaction: when the bet was placed or settled. */
  readonly createdAt: Date;
}

interface OutboxRow {
  kind: 'RESERVE' | 'SETTLE';
  reserve_id: string;
  player_id: string;
  payload: unknown;
  created_at: Date;
}

/** Attempts before a failing event is parked in `risk_outbox_dead` (T56a). */
export const OUTBOX_MAX_ATTEMPTS = 5;

/**
 * Claims an event by deleting it (whoever deletes it applies it, in the same transaction that
 * updates the counters; a concurrent claimer skips it), locks the player's risk row and reads the
 * settlement to count, in one call (migration `risk-open`).
 */
const OPEN_SQL = 'SELECT * FROM risk_open($1, $2)';

const PENDING_OUTBOX_SQL = `
  SELECT kind, reserve_id, player_id, payload, created_at FROM risk_outbox
  WHERE created_at < now() - ($1::int * interval '1 millisecond')
  ORDER BY created_at, id LIMIT $2`;

const FAIL_OUTBOX_SQL = `
  UPDATE risk_outbox SET attempts = attempts + 1, last_error = left($3, 500)
  WHERE kind = $1 AND reserve_id = $2
  RETURNING attempts`;

const BURY_OUTBOX_SQL = `
  WITH gone AS (DELETE FROM risk_outbox WHERE kind = $1 AND reserve_id = $2 RETURNING *)
  INSERT INTO risk_outbox_dead (id, kind, reserve_id, player_id, payload, created_at, attempts, last_error)
  SELECT id, kind, reserve_id, player_id, payload, created_at, attempts, last_error FROM gone`;

const SAVE_SCORE_SQL = `
  UPDATE player_risk SET score = $2, level = $3, below_threshold_since = $4, counters = $5,
                         signals = $6, updated_at = $7
  WHERE player_id = $1`;

const HISTORY_SQL = `
  INSERT INTO player_level_history (player_id, from_level, to_level, score, cause, actor, reason, created_at)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;

const OVERRIDE_SQL = `
  UPDATE player_risk SET override_level = $2, override_reason = $3, override_by = $4,
                         override_at = $5, updated_at = $6
  WHERE player_id = $1`;

/** `changed_at` is the database time, as for rule-set publications: one clock for the whole audit trail. */
const OVERRIDE_AUDIT_SQL = `
  INSERT INTO rule_audit (kind, actor, reason, player_id, diff)
  VALUES ($1, $2, $3, $4, $5)`;

function toSettlement(row: OpenRow): SettlementObservation | undefined {
  if (row.stake === null || row.settle_result === null) return undefined;
  return {
    stakeMinor: BigInt(row.stake),
    payoutMinor: BigInt(row.payout ?? '0'),
    result: row.settle_result,
  };
}

function toPlayerRisk(row: RiskRow): PlayerRiskRow {
  return {
    score: row.score,
    level: row.level,
    belowThresholdSince: row.below_threshold_since,
    overrideLevel: row.override_level,
    counters: row.counters,
  };
}

/** A parameter of the statements sent as literals. */
type SqlValue = string | number | Date | null;

function historyValues(entry: LevelHistoryEntry): SqlValue[] {
  return [
    entry.playerId,
    entry.fromLevel,
    entry.toLevel,
    entry.score,
    entry.cause,
    entry.actor,
    entry.reason,
    entry.at,
  ];
}

/** A value as a quoted SQL literal (`escapeLiteral` of node-postgres), typed by where it lands. */
function literal(client: PoolClient, value: SqlValue): string {
  if (value === null) return 'NULL';
  if (value instanceof Date) return client.escapeLiteral(value.toISOString());
  return client.escapeLiteral(String(value));
}

/**
 * `sql` with every `$n` replaced by the literal of `values[n-1]`, in one pass. Only for statements
 * sent together in one message, which the protocol allows without bound parameters only.
 * No operator text goes this way: overrides keep bound parameters.
 */
export function inlined(client: PoolClient, sql: string, values: readonly SqlValue[]): string {
  return sql.replace(/\$(\d+)/g, (placeholder, position: string) => {
    const value = values[Number(position) - 1];
    if (value === undefined) throw new Error(`no value for ${placeholder}`);
    return literal(client, value);
  });
}

function writeStatements(client: PoolClient, write: RiskWrite | undefined): string[] {
  if (!write) return [];
  const { update, history } = write;
  const save = inlined(client, SAVE_SCORE_SQL, [
    update.playerId,
    update.score,
    update.level,
    update.belowThresholdSince,
    JSON.stringify(update.counters),
    JSON.stringify(update.signals),
    update.at,
  ]);
  if (!history) return [save];
  return [save, inlined(client, HISTORY_SQL, historyValues(history))];
}

function toClaimedEvent(row: OpenRow | undefined): ClaimedEvent | undefined {
  const event = toOutboxEvent(row);
  if (!row || !event) return undefined;
  return {
    event,
    player: row.has_player ? toPlayerRisk(row) : undefined,
    settlement: toSettlement(row),
  };
}

function toOutboxEvent(row: OutboxRow | undefined): OutboxEvent | undefined {
  if (!row) return undefined;
  return {
    kind: row.kind,
    reserveId: row.reserve_id,
    playerId: row.player_id,
    payload: row.payload,
    createdAt: row.created_at,
  };
}

/** SQL of one risk update, inside the transaction that holds the player's risk row lock. */
export class RiskTransaction {
  constructor(private readonly client: PoolClient) {}

  async lockPlayer(playerId: string): Promise<PlayerRiskRow | undefined> {
    const { rows } = await this.client.query<RiskRow>(LOCK_SQL, [playerId]);
    const row = rows[0];
    return row && toPlayerRisk(row);
  }

  /** Claims one event (and locks its player) inside this transaction: `risk_open`. */
  async claimOutbox(
    kind: OutboxEvent['kind'],
    reserveId: string,
  ): Promise<OutboxEvent | undefined> {
    const { rows } = await this.client.query<OpenRow>(OPEN_SQL, [kind, reserveId]);
    return toOutboxEvent(rows[0]);
  }

  async failOutbox(kind: OutboxEvent['kind'], reserveId: string, error: string): Promise<boolean> {
    const { rows } = await this.client.query<{ attempts: number }>(FAIL_OUTBOX_SQL, [
      kind,
      reserveId,
      error,
    ]);
    if ((rows[0]?.attempts ?? 0) < OUTBOX_MAX_ATTEMPTS) return false;
    await this.client.query(BURY_OUTBOX_SQL, [kind, reserveId]);
    return true;
  }

  async addHistory(entry: LevelHistoryEntry): Promise<void> {
    await this.client.query(HISTORY_SQL, historyValues(entry));
  }

  /** Sets or clears the override and writes its `rule_audit` row (who, when, before/after, why). */
  async setOverride(change: OverrideChange): Promise<void> {
    const isSet = change.level !== null;
    await this.client.query(OVERRIDE_SQL, [
      change.playerId,
      change.level,
      isSet ? change.reason : null,
      isSet ? change.actor : null,
      isSet ? change.at : null,
      change.at,
    ]);
    const diff = [{ path: 'overrideLevel', before: change.previousLevel, after: change.level }];
    await this.client.query(OVERRIDE_AUDIT_SQL, [
      isSet ? 'LEVEL_OVERRIDE_SET' : 'LEVEL_OVERRIDE_CLEARED',
      change.actor,
      change.reason,
      change.playerId,
      JSON.stringify(diff),
    ]);
  }
}

/** SQL access of the risk engine: player risk rows, level history and override audit. */
export class RiskRepository {
  constructor(private readonly pool: Pool) {}

  /** Events written in a money transaction and not yet applied, older than `minAgeMs` (database clock). */
  async pendingOutbox(minAgeMs: number, limit: number): Promise<OutboxEvent[]> {
    const { rows } = await this.pool.query<OutboxRow>(PENDING_OUTBOX_SQL, [minAgeMs, limit]);
    return rows.flatMap((row) => toOutboxEvent(row) ?? []);
  }

  /**
   * Counts a failed attempt on an event and parks it in `risk_outbox_dead` after
   * {@link OUTBOX_MAX_ATTEMPTS}. Returns true when it was parked.
   */
  recordOutboxFailure(
    kind: OutboxEvent['kind'],
    reserveId: string,
    error: string,
  ): Promise<boolean> {
    return this.inTransaction(async (transaction) =>
      transaction.failOutbox(kind, reserveId, error),
    );
  }

  /**
   * One risk update in one transaction and two messages to the database (T147): `BEGIN` with
   * `risk_open` (claim, lock, reads), then the writes with `COMMIT`. `score` runs in between, under
   * the player's row lock; returning nothing commits the claim alone. False: nothing to claim.
   */
  async applyEvent(
    kind: OutboxEvent['kind'],
    reserveId: string,
    score: (claimed: ClaimedEvent) => RiskWrite | undefined,
  ): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      const open = inlined(client, OPEN_SQL, [kind, reserveId]);
      const [, opened] = (await client.query(
        `BEGIN; ${open}`,
      )) as unknown as QueryResult<OpenRow>[];
      const claimed = toClaimedEvent(opened?.rows[0]);
      const write = claimed && score(claimed);
      await client.query([...writeStatements(client, write), 'COMMIT'].join('; '));
      return claimed !== undefined;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Runs `work` in one transaction (commit on success, rollback on error). */
  async inTransaction<T>(work: (transaction: RiskTransaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new RiskTransaction(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

/** Same SQL on the back-office pool and role: injected into the override service only (T66, D144). */
export class BackofficeRiskRepository extends RiskRepository {}
