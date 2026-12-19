// Ledger against balances, read with the operator account.
import type { HttpClient } from './client.ts';
import type { Scenario } from './scenario.ts';
import type { Credentials, ReviewOptions } from './types.ts';

/** `null` when the check was run; otherwise why it was not. */
export type Skipped = string | null;

interface Backoffice {
  readonly base: string;
  readonly origin: string;
}

/** On the deployed site the operator API answers only through the back office host's `/api/backoffice`. */
function backofficeOf(options: ReviewOptions): Backoffice {
  return options.backofficeUrl === undefined
    ? { base: `${options.url}/v1/backoffice`, origin: options.url }
    : { base: `${options.backofficeUrl}/api/backoffice`, origin: options.backofficeUrl };
}

async function verify(
  scenario: Scenario,
  http: HttpClient,
  operator: Credentials,
): Promise<Skipped> {
  const { base, origin } = backofficeOf(scenario.options);
  const login = await http.send({
    method: 'POST',
    url: `${base}/auth/login`,
    body: operator,
    headers: { origin },
  });
  if (login.status === 404 && scenario.options.backofficeUrl === undefined) {
    return 'the operator API is not on this host: pass --backoffice-url';
  }
  if (!scenario.check('operator login', login.status === 200, '200', String(login.status))) {
    return null;
  }
  const cookie = login.setCookies.map((line) => line.split(';')[0] ?? '').join('; ');
  const answer = await http.send({
    method: 'GET',
    url: `${base}/reconciliation`,
    headers: { origin, cookie },
  });
  const { status, walletsChecked, mismatches, negativeBalances, exposureBreaches } = answer.body;
  const isOk =
    answer.status === 200 &&
    status === 'OK' &&
    mismatches === 0 &&
    negativeBalances === 0 &&
    exposureBreaches === 0;
  scenario.check(
    'reconciliation',
    isOk,
    'OK with 0 mismatches, 0 negative balances, 0 exposure breaches',
    `${String(answer.status)} ${String(status)}, ${String(walletsChecked)} wallets, ${String(mismatches)} mismatches, ` +
      `${String(negativeBalances)} negative, ${String(exposureBreaches)} breaches`,
  );
  return null;
}

export function reconciliation(scenario: Scenario, http: HttpClient): Promise<Skipped> {
  const { operator } = scenario.options;
  return operator === undefined
    ? Promise.resolve('set OPERATOR_USER and OPERATOR_PASSWORD to read it')
    : verify(scenario, http, operator);
}
