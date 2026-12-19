// Latency of the deployed site as a reviewer sees it: browser routes, through Cloudflare and the tunnel (T41, T59).
// Host Node, no dependencies. One demo player, paced under the per-IP limit of the web BFF (300 req/min,
// apps/web/lib/player/limits.ts), so this measures latency, not load; the load numbers are the k6 runs (T16).
//
//   node scripts/latency-public.ts --url https://gannar.sealwise.org [--seconds 600] [--rps 4]
//
// Two probes split the path: `probe-edge` is answered by Cloudflare itself (/cdn-cgi/trace), `probe-health` crosses
// Cloudflare, tunnel, Caddy and one API replica with no work behind it. Running it again against the loopback
// Caddy of the server (`--url http://127.0.0.1:8580 --host gannar.sealwise.org`) takes Cloudflare and the tunnel
// out, so what is left is ours: BFF, API and database.
import http from 'node:http';
import https from 'node:https';
import { report, type Sample } from './latency-report.ts';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const base = option('--url', process.env.PUBLIC_URL ?? '').replace(/\/+$/, '');
const host = option('--host', '');
const seconds = Number(option('--seconds', '600'));
const rps = Number(option('--rps', '4'));
if (!base || !(seconds > 0) || !(rps > 0) || rps > 4) {
  console.error(
    'Usage: node scripts/latency-public.ts --url https://host [--host name] [--seconds 600] [--rps 1-4]',
  );
  process.exit(2);
}

const isTls = base.startsWith('https:');
const transport = isTls ? https : http;
const agent = new transport.Agent({ keepAlive: true });
const origin = host === '' ? base : `https://${host}`;
const cookies = new Map<string, string>();
const samples: Sample[] = [];
const statuses = new Map<string, number>();

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  ms: number;
  ttfbMs: number;
  isNewConnection: boolean;
}

function send(method: string, route: string, body?: string): Promise<Answer> {
  const headers: Record<string, string> = { origin };
  if (host !== '') headers.host = host;
  if (cookies.size > 0)
    headers.cookie = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const request = transport.request(`${base}${route}`, { method, headers, agent }, (response) => {
      const ttfbMs = performance.now() - started;
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          text: Buffer.concat(chunks).toString('utf8'),
          ms: performance.now() - started,
          ttfbMs,
          isNewConnection: !request.reusedSocket,
        });
      });
    });
    request.setTimeout(30_000, () => request.destroy(new Error(`timeout: ${method} ${route}`)));
    request.on('error', reject);
    request.end(body);
  });
}

const header = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value.join(', ') : (value ?? '');

async function call(name: string, method: string, route: string, body?: unknown): Promise<unknown> {
  const at = new Date().toISOString();
  const answer = await send(method, route, body === undefined ? undefined : JSON.stringify(body));
  for (const line of answer.headers['set-cookie'] ?? []) {
    const pair = line.split(';')[0] ?? '';
    const split = pair.indexOf('=');
    if (split > 0) cookies.set(pair.slice(0, split), pair.slice(split + 1));
  }
  const { status, ms, ttfbMs, isNewConnection } = answer;
  samples.push({
    route: name,
    at,
    status,
    ms,
    ttfbMs,
    isNewConnection,
    ray: header(answer.headers['cf-ray']),
    serverTiming: header(answer.headers['server-timing']),
  });
  const key = `${name} ${String(status)}`;
  statuses.set(key, (statuses.get(key) ?? 0) + 1);
  try {
    return JSON.parse(answer.text);
  } catch {
    return null;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const gap = 1000 / rps;
const decisions = new Map<string, number>();

/** The probes do not count against the BFF limit, so they are not paced. */
async function probe(): Promise<void> {
  if (isTls && host === '') await call('probe-edge', 'GET', '/cdn-cgi/trace');
  await call('probe-health', 'GET', '/health');
}

interface Match {
  matchId: string;
  markets?: { market: string; selections: { selectionId: string; odds: string }[] }[];
}

async function round(): Promise<void> {
  await probe();
  const match = (await call('match', 'GET', '/api/demo/match')) as Match | null;
  await sleep(gap);
  const market = match?.markets?.[0];
  const selection = market?.selections[0];
  if (match !== null && market !== undefined && selection !== undefined) {
    // The BFF never places at a price the player has not seen, and a retried key is the same bet (T68, T69).
    const bet = (await call('bet', 'POST', '/api/wallet/bet', {
      key: crypto.randomUUID(),
      matchId: match.matchId,
      stake: '1.00',
      picks: [{ market: market.market, selectionId: selection.selectionId, odds: selection.odds }],
    })) as { decision?: string; ticket?: string; reasonCodes?: string[] } | null;
    const decision = `${String(bet?.decision)} ${(bet?.reasonCodes ?? []).join(',')}`.trim();
    decisions.set(decision, (decisions.get(decision) ?? 0) + 1);
    await sleep(gap);
    if (bet?.decision === 'ACCEPTED' && bet.ticket) {
      await call('settle', 'POST', '/api/wallet/settle', {
        matchId: match.matchId,
        tickets: [bet.ticket],
      });
      await sleep(gap);
    }
  }
  await call('wallet', 'GET', '/api/demo/wallet');
  await sleep(gap);
}

await call('login', 'POST', '/api/player/login', { username: 'player1', password: 'player-demo' });
// The demo wallet is shared and can be drained by anyone: top it up first (a no-op above 500.00) (T55a).
await call('topup', 'POST', '/api/player/topup', {});
const end = Date.now() + seconds * 1000;
while (Date.now() < end) await round();
agent.destroy();

const { lines, isWithinBudget } = report(samples);
console.log(
  `public latency, ${base}${host === '' ? '' : ` (Host ${host})`}, ${String(seconds)} s at ~${String(rps)} req/s, one demo player`,
);
for (const line of lines) console.log(line);
console.log('statuses:', JSON.stringify(Object.fromEntries(statuses)));
console.log('decisions:', JSON.stringify(Object.fromEntries(decisions)));
const failed = [...statuses].filter(([key]) => !key.endsWith(' 200')).length;
// Not process.exit(): let the sockets close on their own.
process.exitCode = failed === 0 && isWithinBudget ? 0 : 1;
