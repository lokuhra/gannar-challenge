// Shapes shared by the parts of scripts/review-traffic.ts (T93).

/** The scenarios, in the order they run. */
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

export type ScenarioName = (typeof SCENARIO_NAMES)[number];

export interface Credentials {
  readonly username: string;
  readonly password: string;
}

export interface ReviewOptions {
  readonly url: string;
  readonly providerKey: string;
  readonly players: number;
  readonly rps: number;
  readonly seconds: number;
  readonly runId: string;
  readonly log: (line: string) => void;
  readonly only?: readonly string[];
  readonly operator?: Credentials;
  readonly backofficeUrl?: string;
  readonly sleep?: (ms: number) => Promise<void>;
}

export type ScenarioStatus = 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'SKIP';

export interface ScenarioResult {
  readonly name: string;
  readonly status: ScenarioStatus;
}

export interface ReviewReport {
  readonly scenarios: readonly ScenarioResult[];
  /** Answers 429 or 503 that were retried. */
  readonly throttled: number;
  /** 0 passed, 1 a check failed, 3 nothing failed but some result could not be read. */
  readonly exitCode: 0 | 1 | 3;
}
