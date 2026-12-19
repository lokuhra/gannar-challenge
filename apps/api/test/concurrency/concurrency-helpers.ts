import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseError, type Pool } from 'pg';
import { beforeAll } from 'vitest';
import { ReconciliationService } from '../../src/reconciliation/reconciliation.service';
import { createPlayer } from '../db/fixtures';
import type { TestDatabase } from '../db/test-database';

/**
 * Shared pieces of the T11 concurrency suite (specs 002 CA-2/CA-3/CA-3b, 003 CA-2, retry storms of
 * conventions/04). Every scenario runs twice per file: against the real SQL functions (no problem
 * allowed, clean reconciliation) and against a deliberately naive variant applied to its own
 * database, where the same checks must report the bug (conventions/13, D113).
 */

/** Connections of the pool each scenario fires its requests through (real DB-level concurrency). */
export const SCENARIO_POOL_SIZE = 20;

/** SQLSTATE of a deadlock victim (spec 002 CA-3b: must never appear). */
export const DEADLOCK = '40P01';

/** Relative to this folder: `naive/<file>` (T11 variants) or `../naive/<file>` (earlier tasks). */
export async function applyNaiveVariant(pool: Pool, relativePath: string): Promise<void> {
  const sql = await readFile(path.join(__dirname, relativePath), 'utf8');
  await pool.query(sql);
}

/** Registers `applyNaiveVariant` once the naive describe's database is migrated. */
export function useNaiveVariant(db: TestDatabase, relativePath: string): void {
  beforeAll(async () => {
    await applyNaiveVariant(db.pool, relativePath);
  });
}

export interface Settled<T> {
  readonly values: readonly T[];
  readonly errors: readonly unknown[];
}

/** Awaits every task (none short-circuits the others) and splits answers from thrown errors. */
export async function settleAll<T>(tasks: readonly Promise<T>[]): Promise<Settled<T>> {
  const results = await Promise.allSettled(tasks);
  const values: T[] = [];
  const errors: unknown[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') values.push(result.value);
    else errors.push(result.reason);
  }
  return { values, errors };
}

/** One readable line per thrown error kind, `SQLSTATE message x count`. */
export function describeErrors(errors: readonly unknown[]): string[] {
  const counts = new Map<string, number>();
  for (const error of errors) {
    const key =
      error instanceof DatabaseError
        ? `${error.code ?? '?'} ${error.message}`
        : error instanceof Error
          ? error.message
          : String(error);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => `error ${key} x${String(count)}`);
}

/** SQLSTATEs of the thrown errors (non-database errors map to 'none'). */
export function sqlStates(errors: readonly unknown[]): string[] {
  return errors.map((error) => (error instanceof DatabaseError ? (error.code ?? 'none') : 'none'));
}

/** The violation kinds reported by the reconciliation service (spec 003 CA-11), deduplicated. */
export async function reconciliationViolations(pool: Pool): Promise<string[]> {
  const report = await new ReconciliationService(pool).reconcile();
  return [...new Set(report.violations.map((violation) => violation.kind))].sort();
}

/** Creates `count` players named `<prefix><n>`, each with `balanceMinor` cents. */
export async function createPlayers(
  pool: Pool,
  prefix: string,
  count: number,
  balanceMinor: bigint,
): Promise<string[]> {
  const ids = Array.from({ length: count }, (_, index) => `${prefix}${String(index)}`);
  for (const id of ids) await createPlayer(pool, id, balanceMinor);
  return ids;
}

/** Ledger rows of one kind per bet, for the bets that have more than one (double effects). */
export async function duplicatedLedgerRows(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ reserve_id: string; kind: string; n: number }>(
    `SELECT reserve_id, kind, count(*)::int AS n FROM ledger
     WHERE reserve_id IS NOT NULL
     GROUP BY reserve_id, kind HAVING count(*) > 1 ORDER BY reserve_id, kind`,
  );
  return rows.map((row) => `${row.reserve_id} has ${String(row.n)} ${row.kind} ledger rows`);
}
