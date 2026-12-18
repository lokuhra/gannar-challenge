// End-to-end smoke of the deployed site through Cloudflare (T41). Host Node, no dependencies; it only uses
// what a browser can reach (D913), as one fresh demo player:
//
//   node scripts/smoke-public.ts --url https://gannar.sealwise.org
//
// session -> match -> bet (stake held) -> settle (balance moves once) -> same settle again (replay, balance
// unchanged) -> wallet never negative; plus /health, /ready, and /metrics not public. Exit 1 on any failure.
const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const base = (urlIndex >= 0 ? args[urlIndex + 1] : process.env.PUBLIC_URL)?.replace(/\/+$/, '');
if (!base) {
  console.error('Usage: node scripts/smoke-public.ts --url https://host');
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
): Promise<{ status: number; json: unknown; ms: number }> {
  const headers: Record<string, string> = { origin: base as string };
  if (cookies.size > 0)
    headers.cookie = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['content-type'] = 'application/json';
  const started = performance.now();
  const response = await fetch(`${base as string}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(';');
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
  return { status: response.status, json, ms: Math.round(performance.now() - started) };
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
const metrics = await call('GET', '/metrics');
check('GET /metrics is not public', metrics.status !== 200, String(metrics.status));

const session = await call('POST', '/api/demo/session', {});
const player = session.json as { playerId?: string; balance?: Balance };
check('demo session', session.status === 200 && Boolean(player.playerId), String(session.status));
const start = player.balance as Balance;

const matchResponse = await call('GET', '/api/demo/match');
const match = matchResponse.json as {
  matchId: string;
  markets: { market: string; selections: { selectionId: string }[] }[];
};
check('demo match', matchResponse.status === 200 && Boolean(match.matchId));
const market = match.markets.find((item) => item.market === 'match_winner') ?? match.markets[0];
const pick = { market: market.market, selectionId: market.selections[0].selectionId };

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

console.log(
  failures === 0 ? 'public smoke: all checks passed' : `public smoke: ${String(failures)} failed`,
);
process.exit(failures === 0 ? 0 : 1);
