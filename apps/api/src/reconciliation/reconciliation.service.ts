import type { Reconciliation } from 'contracts';
import type { ClientBase } from 'pg';

/** What the service needs from `pg`: a Pool, or a client inside a transaction (tests). */
export type Queryable = Pick<ClientBase, 'query'>;

/** Ledger or counter disagreements (contract `mismatches`). */
export const MISMATCH_KINDS = [
  'BALANCE_MISMATCH',
  'HELD_MISMATCH',
  'OPEN_HOLDS_MISMATCH',
  'EXPOSURE_MISMATCH',
  'EVENT_LIABILITY_MISMATCH',
  'DAILY_LOSS_MISMATCH',
] as const;

/** Amounts below zero (contract `negativeBalances`); available = balance - held. */
export const NEGATIVE_KINDS = [
  'NEGATIVE_BALANCE',
  'NEGATIVE_HELD',
  'NEGATIVE_AVAILABLE',
  'NEGATIVE_EXPOSURE',
  'NEGATIVE_EVENT_LIABILITY',
] as const;

/** Risk caps exceeded (contract `exposureBreaches`). */
export const BREACH_KINDS = ['PLAYER_EXPOSURE_ABOVE_CAP', 'EVENT_LIABILITY_ABOVE_CAP'] as const;

export type ViolationKind =
  (typeof MISMATCH_KINDS)[number] | (typeof NEGATIVE_KINDS)[number] | (typeof BREACH_KINDS)[number];

/**
 * One broken invariant. Amounts are integer cents as decimal strings (bigint-safe, JSON-safe).
 * `expected` is the value the invariant requires (or the cap); null for negatives.
 */
export interface Violation {
  readonly kind: ViolationKind;
  readonly playerId: string | null;
  readonly eventId: string | null;
  readonly shard: number | null;
  readonly expected: string | null;
  readonly actual: string;
}

/** The contract `Reconciliation` plus the detail behind its counters (not sent over HTTP). */
export interface ReconciliationReport extends Reconciliation {
  readonly violations: readonly Violation[];
}

/**
 * Every invariant of conventions/03 and spec 003 CA-11, set-based, in ONE read-only statement, so
 * every check sees the same snapshot (no transaction needed, never blocks writers):
 *
 * - wallet: balance = opening + sum(balance_delta), held = sum(held_delta),
 *   held = sum(stake) of RESERVED bets, exposure = sum(net_liability) of open (RESERVED, DEBITED)
 *   bets; balance, held, available (balance - held) and exposure never below zero;
 * - event liability: each (event, shard) row = sum(net_liability) of the open bets charged to it,
 *   never below zero;
 * - daily loss (D171): today's (UTC) `player_daily_loss` of each player = minus the balance moved by
 *   the DEBIT, PAYOUT and REFUND ledger rows of today, a refund only when its debit is of today too.
 *   Only today: it is the only day the limit reads, and older days were never backfilled;
 * - caps (spec 002): player exposure and the event liability total within the loosest cap any
 *   level could have had under the rule-set versions of the open bets (D107). A cap is compared
 *   with max(stored counter, total of the open bets), so a breach after lost counter updates is
 *   counted as a breach and not only as a mismatch (D113).
 */
const RECONCILIATION_SQL = `
WITH open_bets AS (
  SELECT player_id, state, stake, net_liability, event_ids, liability_shard, rule_set_version
  FROM bets WHERE state IN ('RESERVED', 'DEBITED')
),
rule_caps AS (
  SELECT r.version,
    floor(greatest(money_minor_of(r.rules #>> '{limits,playerExposure,base}'),
                   money_minor_of(r.rules #>> '{limits,playerExposure,live}')) * m.loosest)::bigint AS player_cap,
    floor(greatest(money_minor_of(r.rules #>> '{limits,eventLiability,base}'),
                   money_minor_of(r.rules #>> '{limits,eventLiability,live}')) * m.loosest)::bigint AS event_cap
  FROM rule_sets r
  CROSS JOIN LATERAL (
    SELECT coalesce(max(value::numeric), 1) AS loosest
    FROM jsonb_each_text(coalesce(r.rules -> 'levelMultipliers', '{}'::jsonb))
  ) AS m
),
active_caps AS (
  SELECT player_cap, event_cap FROM rule_caps ORDER BY version DESC LIMIT 1
),
ledger_sums AS (
  SELECT player_id, sum(balance_delta) AS balance_delta, sum(held_delta) AS held_delta
  FROM ledger GROUP BY player_id
),
player_open AS (
  SELECT b.player_id,
    sum(b.stake) FILTER (WHERE b.state = 'RESERVED') AS held,
    sum(b.net_liability) AS exposure,
    max(c.player_cap) AS cap
  FROM open_bets b JOIN rule_caps c ON c.version = b.rule_set_version
  GROUP BY b.player_id
),
wallet_rows AS (
  SELECT w.player_id, w.balance, w.held, w.exposure,
    w.opening_balance + coalesce(l.balance_delta, 0) AS ledger_balance,
    coalesce(l.held_delta, 0) AS ledger_held,
    coalesce(o.held, 0) AS open_held,
    coalesce(o.exposure, 0) AS open_exposure,
    coalesce(o.cap, (SELECT player_cap FROM active_caps)) AS exposure_cap
  FROM wallets w
  LEFT JOIN ledger_sums l ON l.player_id = w.player_id
  LEFT JOIN player_open o ON o.player_id = w.player_id
),
shard_open AS (
  SELECT e.event_id, b.liability_shard AS shard, sum(b.net_liability) AS used
  FROM open_bets b CROSS JOIN LATERAL unnest(b.event_ids) AS e(event_id)
  GROUP BY e.event_id, b.liability_shard
),
shard_rows AS (
  SELECT coalesce(el.event_id, so.event_id) AS event_id, coalesce(el.shard, so.shard) AS shard,
    el.used AS used, coalesce(so.used, 0) AS open_used
  FROM event_liability el
  FULL JOIN shard_open so ON so.event_id = el.event_id AND so.shard = el.shard
),
event_caps AS (
  SELECT e.event_id, max(c.event_cap) AS cap
  FROM open_bets b CROSS JOIN LATERAL unnest(b.event_ids) AS e(event_id)
  JOIN rule_caps c ON c.version = b.rule_set_version
  GROUP BY e.event_id
),
event_totals AS (
  SELECT t.event_id, greatest(t.used, coalesce(ot.used, 0)) AS used,
    coalesce(ec.cap, (SELECT event_cap FROM active_caps)) AS cap
  FROM (SELECT event_id, sum(used) AS used FROM event_liability GROUP BY event_id) t
  FULL JOIN (SELECT event_id, sum(used) AS used FROM shard_open GROUP BY event_id) ot
    ON ot.event_id = t.event_id
  LEFT JOIN event_caps ec ON ec.event_id = coalesce(t.event_id, ot.event_id)
),
today AS (
  SELECT (now() AT TIME ZONE 'UTC')::date AS day
),
ledger_today AS (
  SELECT l.player_id, -sum(l.balance_delta) AS net
  FROM ledger l CROSS JOIN today t
  WHERE l.kind IN ('DEBIT', 'PAYOUT', 'REFUND')
    AND (l.created_at AT TIME ZONE 'UTC')::date = t.day
    AND (l.kind <> 'REFUND' OR EXISTS (
      SELECT 1 FROM ledger d WHERE d.reserve_id = l.reserve_id AND d.kind = 'DEBIT'
        AND (d.created_at AT TIME ZONE 'UTC')::date = t.day))
  GROUP BY l.player_id
),
daily_rows AS (
  SELECT coalesce(c.player_id, l.player_id) AS player_id,
    coalesce(c.net, 0) AS counted, coalesce(l.net, 0) AS moved
  FROM (SELECT p.player_id, p.net FROM player_daily_loss p JOIN today t ON t.day = p.day) c
  FULL JOIN ledger_today l ON l.player_id = c.player_id
),
violations (kind, player_id, event_id, shard, expected, actual) AS (
  SELECT 'BALANCE_MISMATCH', player_id, NULL::text, NULL::int, ledger_balance, balance
    FROM wallet_rows WHERE balance <> ledger_balance
  UNION ALL SELECT 'HELD_MISMATCH', player_id, NULL, NULL, ledger_held, held
    FROM wallet_rows WHERE held <> ledger_held
  UNION ALL SELECT 'OPEN_HOLDS_MISMATCH', player_id, NULL, NULL, open_held, held
    FROM wallet_rows WHERE held <> open_held
  UNION ALL SELECT 'EXPOSURE_MISMATCH', player_id, NULL, NULL, open_exposure, exposure
    FROM wallet_rows WHERE exposure <> open_exposure
  UNION ALL SELECT 'NEGATIVE_BALANCE', player_id, NULL, NULL, NULL, balance
    FROM wallet_rows WHERE balance < 0
  UNION ALL SELECT 'NEGATIVE_HELD', player_id, NULL, NULL, NULL, held
    FROM wallet_rows WHERE held < 0
  UNION ALL SELECT 'NEGATIVE_AVAILABLE', player_id, NULL, NULL, NULL, balance - held
    FROM wallet_rows WHERE held > balance
  UNION ALL SELECT 'NEGATIVE_EXPOSURE', player_id, NULL, NULL, NULL, exposure
    FROM wallet_rows WHERE exposure < 0
  UNION ALL SELECT 'PLAYER_EXPOSURE_ABOVE_CAP', player_id, NULL, NULL, exposure_cap, greatest(exposure, open_exposure)
    FROM wallet_rows WHERE greatest(exposure, open_exposure) > exposure_cap
  UNION ALL SELECT 'EVENT_LIABILITY_MISMATCH', NULL, event_id, shard::int, open_used, coalesce(used, 0)
    FROM shard_rows WHERE used IS DISTINCT FROM open_used AND NOT (used IS NULL AND open_used = 0)
  UNION ALL SELECT 'NEGATIVE_EVENT_LIABILITY', NULL, event_id, shard::int, NULL, used
    FROM shard_rows WHERE used < 0
  UNION ALL SELECT 'EVENT_LIABILITY_ABOVE_CAP', NULL, event_id, NULL, cap, used
    FROM event_totals WHERE used > cap
  UNION ALL SELECT 'DAILY_LOSS_MISMATCH', player_id, NULL, NULL, moved, counted
    FROM daily_rows WHERE counted <> moved
)
SELECT
  (SELECT count(*) FROM wallets)::int AS "walletsChecked",
  coalesce(jsonb_agg(jsonb_build_object(
    'kind', kind, 'playerId', player_id, 'eventId', event_id, 'shard', shard,
    'expected', expected::text, 'actual', actual::text)
    ORDER BY kind, player_id, event_id, shard), '[]'::jsonb) AS violations
FROM violations
`;

/** spec 003 CA-11: ledger versus wallet, holds, exposure and caps, checked in one snapshot. */
export class ReconciliationService {
  constructor(private readonly database: Queryable) {}

  async reconcile(): Promise<ReconciliationReport> {
    const checkedAt = new Date().toISOString();
    const { rows } = await this.database.query<{ walletsChecked: number; violations: Violation[] }>(
      RECONCILIATION_SQL,
    );
    const row = rows[0];
    if (!row) throw new Error('reconciliation query returned no row');
    const countOf = (kinds: readonly ViolationKind[]): number =>
      row.violations.filter((violation) => kinds.includes(violation.kind)).length;
    return {
      status: row.violations.length === 0 ? 'OK' : 'MISMATCH',
      checkedAt,
      walletsChecked: row.walletsChecked,
      mismatches: countOf(MISMATCH_KINDS),
      negativeBalances: countOf(NEGATIVE_KINDS),
      exposureBreaches: countOf(BREACH_KINDS),
      violations: row.violations,
    };
  }
}
