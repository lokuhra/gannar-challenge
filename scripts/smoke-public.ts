// End-to-end smoke of the deployed site through Cloudflare (T41). Host Node, no dependencies; it only uses
// what a browser can reach (D913), as one fresh demo player:
//
//   node scripts/smoke-public.ts --url https://gannar.sealwise.org [--backoffice-url https://gannar-backoffice.sealwise.org]
//
// session -> match -> bet (stake held) -> settle (balance moves once) -> same settle again (replay, balance
// unchanged) -> wallet never negative; plus /health, /ready, and /metrics not public. With --backoffice-url it also
// checks the two-host split (T41a, D914): each host answers 404 to the other one's routes. Exit 1 on any failure.
const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const base = (urlIndex >= 0 ? args[urlIndex + 1] : process.env.PUBLIC_URL)?.replace(/\/+$/, '');
const boIndex = args.indexOf('--backoffice-url');
const backofficeBase = (
  boIndex >= 0 ? args[boIndex + 1] : process.env.BACKOFFICE_PUBLIC_URL
)?.replace(/\/+$/, '');
if (!base) {
  console.error(
    'Usage: node scripts/smoke-public.ts --url https://host [--backoffice-url https://host]',
  );
  process.exit(2);
}

interface Balance {
  total: string;
  held: string;
  available: string;
}

const cookies = new Map<string, string>();
let failures = 0;

function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
}

async function call(
  method: string,
  route: string,
  body?: unknown,
  host: string = base as string,
): Promise<{ status: number; json: unknown; ms: number; location: string | null }> {
  const headers: Record<string, string> = { origin: host };
  if (host === base && cookies.size > 0)
    headers.cookie = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['content-type'] = 'application/json';
  const started = performance.now();
  const response = await fetch(`${host}${route}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'manual',
  });
  for (const line of host === base ? response.headers.getSetCookie() : []) {
    const pair = line.split(';')[0] ?? '';
    const at = pair.indexOf('=');
    if (at > 0) cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return {
    status: response.status,
    json,
    ms: Math.round(performance.now() - started),
    location: response.headers.get('location'),
  };
}

const cents = (value: string): number => Math.round(Number(value) * 100);

for (const [route, expected] of [
  ['/health', 200],
  ['/ready', 200],
  ['/', 200],
] as const) {
  const { status, ms } = await call('GET', route);
  check(`GET ${route}`, status === expected, `${String(status)}, ${String(ms)} ms`);
}
// The player pages and the site icons answer 200 on the play host (T41f: they were 404 once).
for (const route of ['/bets', '/responsible-gaming', '/icon.svg', '/apple-icon.png']) {
  const { status } = await call('GET', route);
  check(`GET ${route}`, status === 200, String(status));
}
const metrics = await call('GET', '/metrics');
check('GET /metrics is not public', metrics.status !== 200, String(metrics.status));

const session = await call('POST', '/api/demo/session', {});
const player = session.json as { playerId?: string; balance?: Balance };
check('demo session', session.status === 200 && Boolean(player.playerId), String(session.status));
const start = player.balance as Balance;

// Bets are taken only on catalogue matches (T47); a pre-match one, so no live market is suspended.
interface SmokeMatch {
  matchId: string;
  live?: unknown;
  markets: { market: string; selections: { selectionId: string }[] }[];
}
const matchesResponse = await call('GET', '/api/demo/matches');
const catalogue = Array.isArray(matchesResponse.json) ? (matchesResponse.json as SmokeMatch[]) : [];
const match = catalogue.find((item) => item.live === undefined && item.markets.length > 0);
check(
  'demo match',
  matchesResponse.status === 200 && match !== undefined,
  String(catalogue.length),
);
if (match === undefined) throw new Error('no pre-match catalogue match with markets');
const market = match.markets.find((item) => item.market === 'match_winner') ?? match.markets[0];
const selection = market?.selections[0];
if (market === undefined || selection === undefined) throw new Error('match without markets');
const pick = { market: market.market, selectionId: selection.selectionId };

const stake = '10.00';
const bet = await call('POST', '/api/wallet/bet', { matchId: match.matchId, stake, picks: [pick] });
const placed = bet.json as { decision?: string; ticket?: string };
check(
  'bet accepted',
  bet.status === 200 && placed.decision === 'ACCEPTED',
  `${String(bet.status)} ${String(placed.decision)}, ${String(bet.ms)} ms`,
);

const afterBet = (await call('GET', '/api/demo/wallet')).json as Balance;
check(
  'stake left the available balance',
  cents(afterBet.available) === cents(start.available) - cents(stake),
  `${start.available} -> ${afterBet.available}`,
);

const settleBody = { matchId: match.matchId, tickets: [placed.ticket] };
const settle = await call('POST', '/api/wallet/settle', settleBody);
check('settle', settle.status === 200, `${String(settle.status)}, ${String(settle.ms)} ms`);
const afterSettle = (await call('GET', '/api/demo/wallet')).json as Balance;
check('nothing held after settle', cents(afterSettle.held) === 0, afterSettle.held);
check('balance never negative', cents(afterSettle.available) >= 0, afterSettle.available);

const again = await call('POST', '/api/wallet/settle', settleBody);
const afterReplay = (await call('GET', '/api/demo/wallet')).json as Balance;
check(
  'settle replay does not move money twice',
  again.status === 200 && afterReplay.total === afterSettle.total,
  `${String(again.status)}, total ${afterSettle.total} -> ${afterReplay.total}`,
);

if (backofficeBase) {
  const bo = backofficeBase;
  // The operator surface lives on its own host; the player routes are not served there, and vice versa.
  for (const route of [
    '/backoffice',
    '/backoffice/login',
    '/api/backoffice/rules',
    '/api/simulation',
  ]) {
    const { status, location } = await call('GET', route);
    check(`play host: ${route} is 404`, status === 404 && location === null, String(status));
  }
  const root = await call('GET', '/', undefined, bo);
  check(
    'back office host: / redirects to /backoffice',
    root.status >= 300 && root.status < 400 && (root.location ?? '').endsWith('/backoffice'),
    `${String(root.status)} ${root.location ?? ''}`,
  );
  for (const route of ['/health', '/ready', '/backoffice/login']) {
    const { status } = await call('GET', route, undefined, bo);
    check(`back office host: GET ${route}`, status === 200, String(status));
  }
  for (const route of [
    '/bets',
    '/responsible-gaming',
    '/api/demo/match',
    '/api/wallet/bet',
    '/api/demo/session',
    '/metrics',
  ]) {
    const { status, location } = await call('GET', route, undefined, bo);
    check(`back office host: ${route} is 404`, status === 404 && location === null, String(status));
  }
  // The icons are shared by both hosts.
  for (const route of ['/icon.svg', '/apple-icon.png']) {
    const { status } = await call('GET', route, undefined, bo);
    check(`back office host: GET ${route}`, status === 200, String(status));
  }
}

console.log(
  failures === 0 ? 'public smoke: all checks passed' : `public smoke: ${String(failures)} failed`,
);
process.exit(failures === 0 ? 0 : 1);
