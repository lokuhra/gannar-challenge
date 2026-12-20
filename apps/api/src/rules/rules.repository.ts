import type { RuleChangeKind } from 'contracts';
import type { Pool } from 'pg';
import type { RuleDiffEntry } from './rule-set-diff';

/** SQLSTATE of a unique violation: a concurrent publication took the same version number. */
const UNIQUE_VIOLATION = '23505';

/** A stored rule-set version as read from `rule_sets` (rules not yet validated). */
export interface StoredRuleSet {
  readonly version: number;
  readonly rules: unknown;
  readonly publishedBy: string;
  readonly publishedAt: Date;
  readonly reason: string;
}

/** One `rule_audit` row. */
export interface StoredRuleChange {
  readonly changeId: string;
  readonly kind: RuleChangeKind;
  readonly actor: string;
  readonly reason: string;
  /** ISO 8601 UTC with microseconds: exact for keyset pagination (a JS Date keeps only ms). */
  readonly changedAt: string;
  readonly fromVersion: number | null;
  readonly toVersion: number | null;
  readonly playerId: string | null;
  readonly diff: RuleDiffEntry[];
}

export interface NewRuleSet {
  readonly baseVersion: number;
  readonly rules: unknown;
  readonly diff: readonly RuleDiffEntry[];
  readonly actor: string;
  readonly reason: string;
}

/** Position after which the next history page starts (newest first). */
export interface ChangeCursor {
  readonly changedAt: string;
  readonly changeId: string;
}

interface RuleSetRow {
  version: number;
  rules: unknown;
  published_by: string;
  published_at: Date;
  reason: string;
}

interface RuleChangeRow {
  change_id: string;
  kind: RuleChangeKind;
  actor: string;
  reason: string;
  changed_at: string;
  from_version: number | null;
  to_version: number | null;
  player_id: string | null;
  diff: RuleDiffEntry[];
}

const RULE_SET_COLUMNS = 'version, rules, published_by, published_at, reason';

/**
 * Publication as one statement: the new version is `baseVersion + 1` and is inserted only while
 * `baseVersion` is still the newest; its audit row is written by the same statement, so a
 * version never exists without its audit. Two publications from the same base both pass the
 * `max(version)` check only if they overlap, and then the primary key lets exactly one commit.
 * The AFTER INSERT trigger of migration 400 sends the NOTIFY, delivered at commit.
 */
const PUBLISH_SQL = `
  WITH published AS (
    INSERT INTO rule_sets (version, rules, published_by, reason)
    SELECT $1::int + 1, $2::jsonb, $3, $4
    WHERE (SELECT max(version) FROM rule_sets) = $1::int
    RETURNING ${RULE_SET_COLUMNS}
  ), audited AS (
    INSERT INTO rule_audit (kind, actor, reason, from_version, to_version, diff)
    SELECT 'RULESET_PUBLISHED', published_by, reason, $1::int, version, $5::jsonb FROM published
  )
  SELECT ${RULE_SET_COLUMNS} FROM published`;

function toRuleSet(row: RuleSetRow): StoredRuleSet {
  return {
    version: row.version,
    rules: row.rules,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
    reason: row.reason,
  };
}

/**
 * The diff as the contract wants it ({path, before, after}). The audit table is append-only and the
 * deployed one holds a row written by the sharding script as a JSON Patch ({op, path, value}); one
 * row that does not fit must not turn the whole history into a 500, so every entry is read
 * defensively: a missing side is null, a JSON Patch becomes its path with the value as "after".
 */
export function normaliseDiff(raw: unknown): RuleDiffEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: unknown): RuleDiffEntry[] => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      typeof (entry as { path?: unknown }).path !== 'string'
    ) {
      return [];
    }
    const {
      path: rawPath,
      before,
      after,
      value,
    } = entry as Record<string, unknown> & { path: string };
    const path = rawPath.replace(/^\//, '').replace(/\//g, '.');
    return [{ path, before: before ?? null, after: after ?? value ?? null }];
  });
}

function toRuleChange(row: RuleChangeRow): StoredRuleChange {
  return {
    changeId: row.change_id,
    kind: row.kind,
    actor: row.actor,
    reason: row.reason,
    changedAt: row.changed_at,
    fromVersion: row.from_version,
    toVersion: row.to_version,
    playerId: row.player_id,
    diff: normaliseDiff(row.diff),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_VIOLATION
  );
}

/** SQL of rule sets and their audit trail (append-only tables, D109). */
export class RulesRepository {
  constructor(private readonly pool: Pool) {}

  async findActive(): Promise<StoredRuleSet | undefined> {
    const { rows } = await this.pool.query<RuleSetRow>(
      `SELECT ${RULE_SET_COLUMNS} FROM active_rule_set`,
    );
    return rows[0] ? toRuleSet(rows[0]) : undefined;
  }

  async findVersion(version: number): Promise<StoredRuleSet | undefined> {
    const { rows } = await this.pool.query<RuleSetRow>(
      `SELECT ${RULE_SET_COLUMNS} FROM rule_sets WHERE version = $1`,
      [version],
    );
    return rows[0] ? toRuleSet(rows[0]) : undefined;
  }

  /** Inserts `baseVersion + 1` with its audit row; undefined when `baseVersion` is no longer newest. */
  async insertNext(next: NewRuleSet): Promise<StoredRuleSet | undefined> {
    try {
      const { rows } = await this.pool.query<RuleSetRow>(PUBLISH_SQL, [
        next.baseVersion,
        JSON.stringify(next.rules),
        next.actor,
        next.reason,
        JSON.stringify(next.diff),
      ]);
      return rows[0] ? toRuleSet(rows[0]) : undefined;
    } catch (error) {
      if (isUniqueViolation(error)) return undefined;
      throw error;
    }
  }

  /** Audit rows newest first, starting after `cursor` (keyset pagination). */
  async listChanges(limit: number, cursor?: ChangeCursor): Promise<StoredRuleChange[]> {
    const { rows } = await this.pool.query<RuleChangeRow>(
      `SELECT change_id, kind, actor, reason,
              to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS changed_at,
              from_version, to_version, player_id, diff
       FROM rule_audit
       WHERE $1::timestamptz IS NULL OR (changed_at, change_id) < ($1::timestamptz, $2::uuid)
       ORDER BY changed_at DESC, change_id DESC
       LIMIT $3`,
      [cursor?.changedAt ?? null, cursor?.changeId ?? null, limit],
    );
    return rows.map(toRuleChange);
  }
}
