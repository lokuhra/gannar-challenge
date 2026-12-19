// Latency of the deployed site as a reviewer sees it: browser routes, through Cloudflare and the tunnel (T41).
// Host Node, no dependencies. One demo player, paced under the per-IP limit of the web BFF (300 req/min,
// apps/web/lib/player/limits.ts), so this measures latency, not load; the load numbers are the k6 runs (T16).
//
//   node scripts/latency-public.ts --url https://gannar.sealwise.org [--seconds 120] [--rps 3]
const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const base = option('--url', process.env.PUBLIC_URL ?? '').replace(/\/+$/, '');
const seconds = Number(option('--seconds', '120'));
const rps = Number(option('--rps', '3'));
if (!base || !(seconds > 0) || !(rps > 0) || rps > 4) {
  console.error(
    'Usage: node scripts/latency-public.ts --url https://host [--seconds 120] [--rps 1-4]',
  );
  process.exit(2);
}

const cookies = new Map<string, string>();
const samples = new Map<string, number[]>();
const statuses = new Map<string, number>();

async function call(name: string, method: string, route: string, body?: unknown): Promise<unknown> {
  const headers: Record<string, string> = { origin: base };
  if (cookies.size > 0)
    headers.cookie = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['content-type'] = 'application/json';
  const started = performance.now();
  const response = await fetch(`${base}${route}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const ms = performance.now() - started;
  for (const line of response.headers.getSetCookie()) {
    const pair = line.split(';')[0] ?? '';
    const at = pair.indexOf('=');
    if (at > 0) cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  samples.set(name, [...(samples.get(name) ?? []), ms]);
  const key = `${name} ${String(response.status)}`;
  statuses.set(key, (statuses.get(key) ?? 0) + 1);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (sorted: number[], p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;

await call('login', 'POST', '/api/player/login', { username: 'player1', password: 'player-demo' });
// The demo wallet is shared and can be drained by anyone: top it up first (a no-op above 500.00) (T55a).
await call('topup', 'POST', '/api/player/topup', {});
const gap = 1000 / rps;
const end = Date.now() + seconds * 1000;
const decisions = new Map<string, number>();
while (Date.now() < end) {
  const match = (await call('match', 'GET', '/api/demo/match')) as {
    matchId: string;
    markets: { market: string; selections: { selectionId: string; odds: string }[] }[];
  };
  await sleep(gap);
  const market = match.markets[0];
  const selection = market?.selections[0];
  if (market === undefined || selection === undefined) throw new Error('match without markets');
  const pick = {
    market: market.market,
    selectionId: selection.selectionId,
    odds: selection.odds,
  };
  const bet = (await call('bet', 'POST', '/api/wallet/bet', {
    key: crypto.randomUUID(),
    matchId: match.matchId,
    stake: '1.00',
    picks: [pick],
  })) as { decision?: string; ticket?: string; reason?: string } | null;
  const decision = `${String(bet?.decision)}${bet?.reason ? ` ${bet.reason}` : ''}`;
  decisions.set(decision, (decisions.get(decision) ?? 0) + 1);
  await sleep(gap);
  if (bet?.decision === 'ACCEPTED' && bet.ticket) {
    await call('settle', 'POST', '/api/wallet/settle', {
      matchId: match.matchId,
      tickets: [bet.ticket],
    });
    await sleep(gap);
  }
  await call('wallet', 'GET', '/api/demo/wallet');
  await sleep(gap);
}

console.log(
  `public latency, ${base}, ${String(seconds)} s at ~${String(rps)} req/s, one demo player`,
);
console.log('| route | n | p50 ms | p95 ms | p99 ms | max ms |');
console.log('|---|---:|---:|---:|---:|---:|');
for (const [name, values] of samples) {
  const sorted = [...values].sort((a, b) => a - b);
  const row = [50, 95, 99].map((p) => percentile(sorted, p).toFixed(0));
  console.log(
    `| ${name} | ${String(sorted.length)} | ${row.join(' | ')} | ${(sorted[sorted.length - 1] ?? 0).toFixed(0)} |`,
  );
}
console.log('statuses:', JSON.stringify(Object.fromEntries(statuses)));
console.log('decisions:', JSON.stringify(Object.fromEntries(decisions)));
const failed = [...statuses].filter(([key]) => !key.endsWith(' 200')).length;
process.exit(failed === 0 ? 0 : 1);
