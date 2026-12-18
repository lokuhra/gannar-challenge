import { afterEach } from 'vitest';
import {
  ReconciliationService,
  type Queryable,
  type ReconciliationReport,
} from '../../src/reconciliation/reconciliation.service';
import type { TestDatabase } from '../db/test-database';

/**
 * spec 003 CA-11: runs the reconciliation over the whole database and throws with the violation
 * list when any invariant is broken (ledger vs wallet, holds, exposure, negatives, caps).
 */
export async function assertReconciled(database: Queryable): Promise<ReconciliationReport> {
  const report = await new ReconciliationService(database).reconcile();
  if (report.status !== 'OK') {
    throw new Error(
      `reconciliation MISMATCH (${String(report.mismatches)} mismatches, ` +
        `${String(report.negativeBalances)} negatives, ${String(report.exposureBreaches)} cap breaches):\n` +
        JSON.stringify(report.violations, null, 2),
    );
  }
  return report;
}

/**
 * Registers `assertReconciled` after every test of the calling file (spec 003 CA-11). Call it
 * after `useTestDatabase()`, so it runs before the database is dropped. Never use it in a file
 * that corrupts data on purpose.
 */
export function useReconciliation(db: TestDatabase): void {
  afterEach(async () => {
    await assertReconciled(db.pool);
  });
}
