// Runs the scenarios of scripts/review-traffic.ts (T93). Not implemented yet.
import type { ReviewOptions, ReviewReport } from './types.ts';

export const SCENARIO_NAMES = [
  'players',
  'settle-won',
  'settle-lost',
  'cancel',
  'retries',
  'conflict',
  'settle-before-debit',
  'parked',
  'burst',
  'rules',
  'input',
  'load',
  'reconciliation',
] as const;

export function runReview(_options: ReviewOptions): Promise<ReviewReport> {
  return Promise.resolve({ scenarios: [], throttled: 0, exitCode: 0 });
}
