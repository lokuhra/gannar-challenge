// Pieces shared by the chaos runs on the T14 stack (T15 crash-mid-batch, T17 chaos-load): the HTTP
// transport of the witness provider, operator login, the chaos rule set (D116) and player setup.
import { classify, type Answer, type Transport } from './provider.ts';
import type { Call, Plan } from './plan.ts';
import { REPLICA_URLS, sleep } from './stack.ts';

export const BASE_URL = 'http://127.0.0.1:8080';
export const PROVIDER_KEY = process.env['PROVIDER_API_KEY'] ?? 'gannar-stack-provider-key-dev-0001';
const OPERATOR = { username: 'operator', password: 'operator-demo' };
/** D116: holds must outlive the run (setup + batch + outages + replay); the default is 120 s. */
const CHAOS_HOLD_TTL_SECONDS = 900;

/** Why calls went unanswered, counted for the summary line. */
export const failureReasons = new Map<string, number>();

function countFailure(reason: string): void {
  failureReasons.set(reason, (failureReasons.get(reason) ?? 0) + 1);
}

function parseBody(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text.slice(0, 200) };
  }
}

export function httpTransport(timeoutMs = 15_000): Transport {
  return async (call: Call): Promise<Answer> => {
    try {
      const response = await fetch(`${BASE_URL}${call.path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
        body: JSON.stringify(call.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const answer = classify(response.status, parseBody(await response.text()));
      if (answer.kind === 'unanswered') countFailure(answer.reason);
      return answer;
    } catch (error) {
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      countFailure(reason);
      return { kind: 'unanswered', reason };
    }
  };
}

export async function operatorCookie(): Promise<string> {
  const login = await fetch(`${BASE_URL}/v1/backoffice/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(OPERATOR),
  });
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  if (!login.ok || cookie === undefined)
    throw new Error(`operator login failed (${String(login.status)})`);
  return cookie;
}

async function rulesVersionOf(url: string): Promise<number> {
  const text = await fetch(`${url}/metrics`).then((r) => r.text());
  return Number(/^gannar_rule_set_version\s+(\d+)/m.exec(text)?.[1] ?? 0);
}

/** D116: same rules, longer hold TTL, published like an operator would; every replica must see it. */
export async function publishChaosRules(cookie: string, reason: string): Promise<number> {
  const headers = { 'content-type': 'application/json', cookie };
  const active = (await fetch(`${BASE_URL}/v1/backoffice/rules/active`, { headers }).then((r) =>
    r.json(),
  )) as { version: number; rules: Record<string, unknown> };
  // A stack kept from an earlier run already has it: publishing the same rules is refused.
  if (active.rules['holdTtlSeconds'] === CHAOS_HOLD_TTL_SECONDS) return active.version;
  const published = await fetch(`${BASE_URL}/v1/backoffice/rules`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      baseVersion: active.version,
      rules: { ...active.rules, holdTtlSeconds: CHAOS_HOLD_TTL_SECONDS },
      reason,
    }),
  });
  if (published.status !== 201)
    throw new Error(`publish rules: ${String(published.status)} ${await published.text()}`);
  const version = ((await published.json()) as { version: number }).version;
  const deadline = Date.now() + 30_000;
  for (const url of REPLICA_URLS) {
    while ((await rulesVersionOf(url)) !== version) {
      if (Date.now() > deadline) throw new Error(`${url} never loaded rule set ${String(version)}`);
      await sleep(250);
    }
  }
  return version;
}

export async function createPlayers(plan: Plan): Promise<void> {
  for (let from = 0; from < plan.players.length; from += 1_000) {
    const players = plan.players.slice(from, from + 1_000).map((player) => ({
      playerId: player.playerId,
      displayName: 'Chaos',
      openingBalance: '100.00',
      currency: 'USD',
    }));
    const response = await fetch(`${BASE_URL}/v1/demo/players`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
      body: JSON.stringify({ players }),
    });
    if (response.status !== 201)
      throw new Error(`create players: ${String(response.status)} ${await response.text()}`);
  }
}
