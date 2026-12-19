// Runs the scenarios of scripts/review-traffic.ts (T93) and sums up the verdict.
import { burst, conflict, input, retries, rules } from './adversarial-scenarios.ts';
import { HttpClient, Inconclusive } from './client.ts';
import { load } from './load.ts';
import {
  cancel,
  parked,
  players,
  settleBeforeDebit,
  settleLost,
  settleWon,
} from './money-scenarios.ts';
import { Provider } from './provider.ts';
import { reconciliation, type Skipped } from './reconciliation.ts';
import { Scenario } from './scenario.ts';
import {
  SCENARIO_NAMES,
  type ReviewOptions,
  type ReviewReport,
  type ScenarioName,
  type ScenarioResult,
  type ScenarioStatus,
} from './types.ts';

export { SCENARIO_NAMES };

type Play = (scenario: Scenario, http: HttpClient) => Promise<Skipped | undefined>;

const played =
  (play: (scenario: Scenario) => Promise<void>): Play =>
  async (scenario) => {
    await play(scenario);
    return null;
  };

const SCENARIOS: Readonly<Record<ScenarioName, Play>> = {
  players: played(players),
  'settle-won': played(settleWon),
  'settle-lost': played(settleLost),
  cancel: played(cancel),
  retries: played(retries),
  conflict: played(conflict),
  'settle-before-debit': played(settleBeforeDebit),
  parked: played(parked),
  burst: played(burst),
  rules: played(rules),
  input: played(input),
  load: played(load),
  reconciliation,
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A failed check wins over a result that could not be read. */
async function playOne(scenario: Scenario, play: Play, http: HttpClient): Promise<ScenarioStatus> {
  let skipped: Skipped | undefined = null;
  let isInconclusive = false;
  try {
    skipped = await play(scenario, http);
  } catch (error) {
    if (error instanceof Inconclusive) {
      isInconclusive = true;
      scenario.note(error.message);
    } else {
      scenario.failures += 1;
      scenario.note(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (skipped) scenario.note(skipped);
  if (scenario.failures > 0) return 'FAIL';
  if (isInconclusive) return 'INCONCLUSIVE';
  return skipped ? 'SKIP' : 'PASS';
}

/** Every line goes through here: the secrets never reach the output, whatever the API echoes. */
function redacting(options: ReviewOptions): ReviewOptions {
  const secrets = [options.providerKey, options.operator?.password].filter(
    (secret): secret is string => secret !== undefined && secret.length > 0,
  );
  return {
    ...options,
    log: (line) => {
      options.log(secrets.reduce((text, secret) => text.replaceAll(secret, '[redacted]'), line));
    },
  };
}

function exitCodeOf(results: readonly ScenarioResult[]): ReviewReport['exitCode'] {
  if (results.some((result) => result.status === 'FAIL')) return 1;
  return results.some((result) => result.status === 'INCONCLUSIVE') ? 3 : 0;
}

export async function runReview(input_: ReviewOptions): Promise<ReviewReport> {
  const options = redacting({ ...input_, sleep: input_.sleep ?? wait });
  const http = new HttpClient(options.sleep ?? wait);
  const provider = new Provider(http, options.url, options.providerKey);
  options.log(`review traffic against ${options.url}, ids start with ${options.runId}`);
  const results: ScenarioResult[] = [];
  for (const name of SCENARIO_NAMES) {
    if (options.only !== undefined && !options.only.includes(name)) continue;
    options.log(`\n${name}`);
    const scenario = new Scenario(name, options, provider);
    const status = await playOne(scenario, SCENARIOS[name], http);
    options.log(`${status}  ${name}`);
    results.push({ name, status });
  }
  options.log(
    `\n429/503 answers: ${String(http.throttled)} (retried with the same ids; none counts as a money error)`,
  );
  const count = (status: ScenarioStatus): string =>
    `${String(results.filter((result) => result.status === status).length)} ${status}`;
  options.log([count('PASS'), count('FAIL'), count('INCONCLUSIVE'), count('SKIP')].join(', '));
  return { scenarios: results, throttled: http.throttled, exitCode: exitCodeOf(results) };
}
