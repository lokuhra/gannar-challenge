// Latency of the deployed site as a reviewer sees it: browser routes, through Cloudflare and the tunnel (T41, T59).
// Host Node, no dependencies. Five demo players in rotation, paced under the per-IP limit of the web BFF (300 req/min,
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
import {
  allBettable,
  betSlipOf,
  DecisionTally,
  PairPicker,
  type ProbeMatch,
} from './latency-probe.ts';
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
// One cookie jar per demo player: each logs in once and the probe switches jar per bet (T83).
const players = ['player1', 'player2', 'player3', 'player4', 'player5'];
const jars = new Map<string, Map<string, string>>(players.map((name) => [name, new Map()]));
let cookies = jars.get('player1') ?? new Map<string, string>();
const samples: Sample[] = [];
const statuses = new Map<string, number>();

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  ms: number;
  ttfbMs: number;
  /** Until TCP and TLS were ready; 0 on a reused connection. */
  connectMs: number;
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
    let connectMs = 0;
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
          connectMs,
          isNewConnection: !request.reusedSocket,
        });
      });
    });
    // A socket still connecting is a new connection: note when it is ready (TLS handshake included).
    request.on('socket', (socket) => {
      if (request.reusedSocket) return;
      socket.once(isTls ? 'secureConnect' : 'connect', () => {
        connectMs = performance.now() - started;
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
  const { status, ms, ttfbMs, connectMs, isNewConnection } = answer;
  samples.push({
    route: name,
    at,
    status,
    ms,
    ttfbMs,
    isNewConnection,
    connectMs,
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
const tally = new DecisionTally();
const picker = new PairPicker(players);

/** The probes do not count against the BFF limit, so they are not paced. */
async function probe(): Promise<void> {
  if (isTls && host === '') await call('probe-edge', 'GET', '/cdn-cgi/trace');
  await call('probe-health', 'GET', '/health');
}

/**
 * The BFF takes only catalogue matches, open and before kickoff, at the price shown (T68, D929): the probe lists the
 * catalogue once, goes round the matches that are PRE and reads each one fresh before betting on it. A new key
 * per bet, so every bet is a real one; a bet that is not accepted makes the next round list the catalogue again.
 */
let candidates: string[] = [];

async function refreshCandidates(): Promise<void> {
  const list = (await call('matches', 'GET', '/api/demo/matches')) as ProbeMatch[] | null;
  candidates = allBettable(Array.isArray(list) ? list : []).map((item) => item.matchId);
  await sleep(gap);
}

/** EVENT_CLOSED is per player and per match instance: that pair is burnt for the rest of the run (T83). */
async function round(): Promise<void> {
  await probe();
  let pair = picker.next(candidates);
  if (pair === undefined) {
    await refreshCandidates();
    pair = picker.next(candidates);
  }
  if (pair !== undefined) {
    cookies = jars.get(pair.player) ?? cookies;
    const match = (await call(
      'match',
      'GET',
      `/api/demo/match?matchId=${encodeURIComponent(pair.matchId)}`,
    )) as ProbeMatch | null;
    await sleep(gap);
    const [open] = match === null ? [] : allBettable([match]);
    if (open === undefined) {
      candidates = []; // gone live or locked since the list: look again next round
    } else {
      const bet = (await call(
        'bet',
        'POST',
        '/api/wallet/bet',
        betSlipOf(open, crypto.randomUUID()),
      )) as { decision?: string; ticket?: string; reasonCodes?: string[] } | null;
      const reasons = bet?.reasonCodes ?? [];
      tally.add(bet?.decision, reasons);
      if (reasons.includes('EVENT_CLOSED')) picker.burn(pair.player, open.matchId);
      await sleep(gap);
      if (bet?.decision === 'ACCEPTED' && bet.ticket) {
        await call('settle', 'POST', '/api/wallet/settle', {
          matchId: open.matchId,
          tickets: [bet.ticket],
        });
        await sleep(gap);
      }
    }
  }
  await call('wallet', 'GET', '/api/demo/wallet');
  await sleep(gap);
}

for (const name of players) {
  cookies = jars.get(name) ?? cookies;
  await call('login', 'POST', '/api/player/login', { username: name, password: 'player-demo' });
  // The demo wallet is shared and can be drained by anyone: top it up first (a no-op above 500.00) (T55a).
  await call('topup', 'POST', '/api/player/topup', {});
}
const end = Date.now() + seconds * 1000;
while (Date.now() < end) await round();
agent.destroy();

const { lines, isWithinBudget } = report(samples);
console.log(
  `public latency, ${base}${host === '' ? '' : ` (Host ${host})`}, ${String(seconds)} s at ~${String(rps)} req/s, ${String(players.length)} demo players`,
);
for (const line of lines) console.log(line);
console.log('statuses:', JSON.stringify(Object.fromEntries(statuses)));
for (const line of tally.lines()) console.log(line);
console.log(`burnt (player, match) pairs: ${String(picker.burntCount)}`);
const failed = [...statuses].filter(([key]) => !key.endsWith(' 200')).length;
// Not process.exit(): let the sockets close on their own.
process.exitCode = failed === 0 && isWithinBudget ? 0 : 1;
