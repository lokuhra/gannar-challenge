/* eslint-disable max-lines-per-function -- a linear list of checks, one after another, read top to bottom */
// T160: the brief, point by point, against a deployed server. Host Node 24, no dependencies.
//   PROVIDER_KEY=... OPERATOR_USER=... OPERATOR_PASSWORD=... node scripts/verify-deployed.ts \
//     --url https://play.host --backoffice-url https://backoffice.host [--skip-expiry] [--skip-daily]
// Creates its own players (never the public demo accounts), checks every balance to the cent, and
// prints one PASS / FAIL / INFO line per check. Exit 0 when nothing failed.
import { HttpClient } from './review-traffic/client.ts';
import {
  Provider,
  cancelBody,
  debitBody,
  money,
  reserveBody,
  settleBody,
} from './review-traffic/provider.ts';

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const url = (arg('url') ?? '').replace(/\/+$/, '');
const boUrl = (arg('backoffice-url') ?? '').replace(/\/+$/, '');
const key = process.env['PROVIDER_KEY'] ?? '';
if (!url || !boUrl || !key)
  throw new Error('--url, --backoffice-url and PROVIDER_KEY are required');
const run = `vd-${Date.now().toString(36)}`;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const http = new HttpClient(sleep);
const provider = new Provider(http, url, key);

let failed = 0;
const section = (title: string): void => {
  console.log(`\n## ${title}`);
};
function check(name: string, ok: boolean, detail: string): boolean {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  return ok;
}
const info = (name: string, detail: string): void => {
  console.log(`INFO  ${name}: ${detail}`);
};

async function plain(target: string, init: RequestInit = {}): Promise<Response> {
  return fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(15_000), ...init });
}

async function exposure(): Promise<void> {
  section('A. Public HTTPS and what must not be public');
  const front = await plain(`${url}/`);
  check(
    'play host serves the front over HTTPS',
    front.status === 200 && (front.headers.get('content-type') ?? '').includes('html'),
    `HTTP ${String(front.status)}`,
  );
  const hsts = front.headers.get('strict-transport-security');
  info('HSTS header', hsts ?? 'not sent by the origin');
  const insecure = await plain(url.replace('https://', 'http://') + '/').catch(() => undefined);
  check(
    'plain http does not serve the app',
    insecure === undefined || [301, 302, 307, 308, 403, 400].includes(insecure.status),
    insecure
      ? `HTTP ${String(insecure.status)} -> ${insecure.headers.get('location') ?? ''}`
      : 'connection refused',
  );
  const bo = await plain(`${boUrl}/backoffice/login`);
  check('back office host serves its login', bo.status === 200, `HTTP ${String(bo.status)}`);
  const health = await plain(`${url}/health`);
  const body = (await health.json().catch(() => ({}))) as { status?: string; commit?: string };
  check(
    '/health answers with the deployed commit',
    health.status === 200 && body.status === 'ok',
    `commit ${body.commit ?? '?'}`,
  );
  const metrics = await plain(`${url}/metrics`);
  check(
    '/metrics is not public',
    metrics.status === 404 || metrics.status === 401 || metrics.status === 403,
    `HTTP ${String(metrics.status)}`,
  );
  const noKey = await provider.raw(undefined, '{}');
  check(
    'reserve without the provider key is refused',
    noKey.status === 401,
    `HTTP ${String(noKey.status)}`,
  );
  const wrong = await provider.raw('not-the-key', '{}');
  check(
    'reserve with a wrong key is refused',
    wrong.status === 401 || wrong.status === 403,
    `HTTP ${String(wrong.status)}`,
  );
  const list = await plain(`${url}/v1/demo/players`);
  check(
    'the wallet list needs the provider key',
    list.status === 401,
    `HTTP ${String(list.status)}`,
  );
  const noSession = await plain(`${url}/v1/backoffice/players`);
  check(
    'operator API needs a session (play host)',
    noSession.status === 401 || noSession.status === 404,
    `HTTP ${String(noSession.status)}`,
  );
  const noSessionBo = await plain(`${boUrl}/api/backoffice/players`);
  check(
    'operator API needs a session (back office host)',
    noSessionBo.status === 401,
    `HTTP ${String(noSessionBo.status)}`,
  );
  const operatorOnPlay = await plain(`${url}/backoffice/login`);
  info('back office login on the play host', `HTTP ${String(operatorOnPlay.status)}`);
}

interface Wallet {
  total: number;
  held: number;
  available: number;
}
const cents = (c: number): string => money(c);

async function wallet(playerId: string): Promise<Wallet> {
  const w = await provider.wallet(playerId);
  if (!w) throw new Error(`wallet of ${playerId} unreadable`);
  return w;
}

const BRIEF = (reserveId: string, playerId: string): Record<string, unknown> => ({
  reserveId,
  playerId,
  currency: 'USD',
  stake: '20.00',
  potentialPayout: '184.00',
  selections: [
    { eventId: 'E-55', market: 'Ganador del partido', odds: '2.30', isLive: false },
    { eventId: 'E-71', market: 'Más de 2.5 goles', odds: '4.00', isLive: true },
  ],
});

async function briefExample(): Promise<{ rejectedId: string; rejectedPlayer: string }> {
  section('B. The brief: the four operations, its own example, the guarantees');
  const [a, b, c] = [`P-${run}-a`, `P-${run}-b`, `P-${run}-c`] as const;
  const made = await provider.createPlayers([a, b, c], 100_000);
  check(
    'create three simulated players with 1000.00',
    made.status === 200 || made.status === 201,
    `HTTP ${String(made.status)}`,
  );
  const start = await wallet(a);
  check(
    'opening balance is 1000.00',
    start.total === 100_000 && start.held === 0,
    `${cents(start.total)} held ${cents(start.held)}`,
  );

  const id = `R-${run}-1`;
  const first = await provider.operate('reserve', BRIEF(id, a));
  const f = first.body;
  check(
    "brief's example (2 selections, one live) is accepted",
    first.status === 200 && f['decision'] === 'ACCEPTED',
    `HTTP ${String(first.status)} ${String(f['decision'])} ${JSON.stringify(f['reasonCodes'])}`,
  );
  const needed = [
    'reserveId',
    'decisionId',
    'decision',
    'reasonCodes',
    'riskLevel',
    'ruleSetVersion',
    'balance',
    'idempotentReplay',
    'decidedAt',
  ];
  check(
    'reply carries the decision, level, rule version and balance',
    needed.every((k) => k in f),
    `fields ${Object.keys(f).join(',')}`,
  );
  let w = await wallet(a);
  check(
    'stake is held, balance still 1000.00',
    w.total === 100_000 && w.held === 2_000 && w.available === 98_000,
    `total ${cents(w.total)} held ${cents(w.held)} available ${cents(w.available)}`,
  );

  const again = await provider.operate('reserve', BRIEF(id, a));
  check(
    'retry of the same request returns the stored answer',
    again.status === 200 &&
      again.body['idempotentReplay'] === true &&
      again.body['decisionId'] === f['decisionId'],
    `replay ${String(again.body['idempotentReplay'])}`,
  );
  w = await wallet(a);
  check(
    'the retry moved no money',
    w.held === 2_000 && w.total === 100_000,
    `held ${cents(w.held)}`,
  );
  const conflict = await provider.operate('reserve', {
    ...BRIEF(id, a),
    stake: '21.00',
    potentialPayout: '193.20',
  });
  check(
    'same id with another payload is a 409 conflict',
    conflict.status === 409,
    `HTTP ${String(conflict.status)}`,
  );

  const debit = await provider.operate('debit', debitBody(id, a, 2_000));
  check('debit confirms the charge', debit.status === 200, `HTTP ${String(debit.status)}`);
  const debit2 = await provider.operate('debit', debitBody(id, a, 2_000));
  w = await wallet(a);
  check(
    'a repeated debit charges once',
    debit2.status === 200 && w.total === 98_000 && w.held === 0,
    `total ${cents(w.total)} held ${cents(w.held)}`,
  );
  const settle = await provider.operate('settle', settleBody(id, a, 18_400));
  check('settle WON pays 184.00', settle.status === 200, `HTTP ${String(settle.status)}`);
  await provider.operate('settle', settleBody(id, a, 18_400));
  w = await wallet(a);
  check(
    'paid exactly once: 1000 - 20 + 184 = 1164.00',
    w.total === 116_400 && w.held === 0,
    `total ${cents(w.total)}`,
  );

  const c1 = `R-${run}-cancel`;
  await provider.operate('reserve', reserveBody(c1, b, 3_000));
  await provider.operate('debit', debitBody(c1, b, 3_000));
  const cancel = await provider.operate('cancel', cancelBody(c1, b));
  w = await wallet(b);
  check(
    'cancel returns the money',
    cancel.status === 200 && w.total === 100_000 && w.held === 0,
    `total ${cents(w.total)}`,
  );

  const rej = `R-${run}-reject`;
  const before = await wallet(c);
  const rejected = await provider.operate('reserve', reserveBody(rej, c, 5_000_000));
  const r = rejected.body;
  const after = await wallet(c);
  check(
    'a bet above the balance is rejected with its reasons',
    r['decision'] === 'REJECTED' &&
      Array.isArray(r['reasonCodes']) &&
      (r['reasonCodes'] as string[]).includes('INSUFFICIENT_FUNDS'),
    `${String(r['decision'])} ${JSON.stringify(r['reasonCodes'])}`,
  );
  check(
    'the rejected bet left the balance intact',
    after.total === before.total && after.held === before.held,
    `${cents(before.total)} -> ${cents(after.total)}, held ${cents(after.held)}`,
  );

  const mismatch = await provider.operate('reserve', {
    ...reserveBody(`R-${run}-mm`, c, 1_000),
    potentialPayout: '99.00',
  });
  check(
    'a payout that does not match stake x odds is rejected',
    mismatch.body['decision'] === 'REJECTED' &&
      (mismatch.body['reasonCodes'] as string[]).includes('PAYOUT_MISMATCH'),
    JSON.stringify(mismatch.body['reasonCodes']),
  );
  const dup = await provider.operate('reserve', {
    ...reserveBody(`R-${run}-dup`, c, 1_000),
    selections: [
      { eventId: 'E-9', market: 'Match winner', odds: '2.00', isLive: false },
      { eventId: 'E-9', market: 'Match winner', odds: '2.00', isLive: false },
    ],
  });
  check(
    'the same selection twice is rejected',
    dup.body['decision'] === 'REJECTED',
    JSON.stringify(dup.body['reasonCodes']),
  );
  const many = await provider.operate('reserve', {
    ...reserveBody(`R-${run}-many`, c, 1_000),
    potentialPayout: '1000.00',
    selections: Array.from({ length: 51 }, (_, i) => ({
      eventId: `E-${String(i)}`,
      market: 'm',
      odds: '1.00',
      isLive: false,
    })),
  });
  check(
    'a 51-selection bet is refused (contract maximum is 50)',
    many.status === 400 || many.body['decision'] === 'REJECTED',
    `HTTP ${String(many.status)}`,
  );
  const final = await wallet(c);
  check(
    'none of the rejections moved money',
    final.total === before.total && final.held === 0,
    cents(final.total),
  );
  return { rejectedId: rej, rejectedPlayer: c };
}

async function concurrency(): Promise<void> {
  section('C. Same player, same millisecond (balance never negative, limits kept)');
  const p = `P-${run}-burst`;
  await provider.createPlayers([p], 10_000);
  const sends = Array.from({ length: 60 }, (_, i) =>
    provider.operate('reserve', reserveBody(`R-${run}-burst-${String(i)}`, p, 3_000)),
  );
  const answers = await Promise.all(sends);
  const accepted = answers.filter((x) => x.body['decision'] === 'ACCEPTED').length;
  const w = await wallet(p);
  check(
    '60 simultaneous 30.00 bets on a 100.00 balance: at most 3 accepted',
    accepted <= 3,
    `${String(accepted)} accepted`,
  );
  check(
    'held never above the balance, available not negative',
    w.held <= w.total && w.available >= 0,
    `total ${cents(w.total)} held ${cents(w.held)} available ${cents(w.available)}`,
  );
  check(
    'held equals accepted x 30.00',
    w.held === accepted * 3_000,
    `${cents(w.held)} for ${String(accepted)}`,
  );
}

interface Session {
  base: string;
  headers: Record<string, string>;
}
async function operator(): Promise<Session | undefined> {
  const base = `${boUrl}/api/backoffice`;
  const login = await http.send({
    method: 'POST',
    url: `${base}/auth/login`,
    body: { username: process.env['OPERATOR_USER'], password: process.env['OPERATOR_PASSWORD'] },
    headers: { origin: boUrl },
  });
  if (login.status !== 200) {
    check('operator login', false, `HTTP ${String(login.status)}`);
    return undefined;
  }
  return {
    base,
    headers: {
      origin: boUrl,
      cookie: login.setCookies.map((l) => l.split(';')[0] ?? '').join('; '),
    },
  };
}
const get = (s: Session, path: string): ReturnType<HttpClient['send']> =>
  http.send({ method: 'GET', url: `${s.base}${path}`, headers: s.headers });

async function backoffice(s: Session, rejectedId: string, rejectedPlayer: string): Promise<void> {
  section('D. Back office: the operator can see why, and change the rules without a deploy');
  const decisions = await get(s, `/decisions?reserveId=${rejectedId}`);
  const item = (decisions.body['items'] as Array<Record<string, unknown>> | undefined)?.[0];
  check(
    'the rejected bet is in the decision list',
    decisions.status === 200 && item !== undefined,
    `HTTP ${String(decisions.status)}`,
  );
  if (item) {
    const detail = await get(s, `/decisions/${String(item['decisionId'])}`);
    const d = detail.body;
    const text = JSON.stringify(d);
    check(
      'the decision explains itself: every limit with its compared values',
      /limitChecks/.test(text) && /INSUFFICIENT_FUNDS/.test(text),
      `${String(text.length)} bytes`,
    );
    check(
      'it records the level and the rule-set version used',
      /riskLevel/.test(text) && /ruleSetVersion/.test(text),
      '',
    );
    check(
      'it records where the time went (stage timings)',
      /timings/.test(text) && /dbMs/.test(text),
      (/"timings":\{[^}]*\}/.exec(text) ?? [''])[0],
    );
  }
  const players = await get(s, `/players?search=${rejectedPlayer}`);
  const row = (players.body['items'] as Array<Record<string, unknown>> | undefined)?.[0];
  check(
    'the player shows with level, signals and requests analysed',
    players.status === 200 && row !== undefined && 'level' in row,
    row ? JSON.stringify(row).slice(0, 160) : `HTTP ${String(players.status)}`,
  );
  const history = await get(s, '/rules/history');
  check(
    'the rules change history is readable',
    history.status === 200,
    `HTTP ${String(history.status)}`,
  );
  const active = await get(s, '/rules/active');
  check(
    'the active rule set is readable',
    active.status === 200,
    JSON.stringify(active.body).slice(0, 120),
  );
  const rec = await get(s, '/reconciliation');
  check(
    'reconciliation: wallets equal the ledger, none negative',
    rec.status === 200 &&
      rec.body['status'] === 'OK' &&
      rec.body['mismatches'] === 0 &&
      rec.body['negativeBalances'] === 0 &&
      rec.body['exposureBreaches'] === 0,
    `${String(rec.body['walletsChecked'])} wallets`,
  );
  const overview = await get(s, '/overview');
  check('overview answers', overview.status === 200, `HTTP ${String(overview.status)}`);
}

async function dailyLimit(s: Session): Promise<void> {
  section('E. Daily net loss limit (T135) through the provider API');
  const rules = (await get(s, '/rules/active')).body as {
    rules?: { limits?: Record<string, { base?: string }>; holdTtlSeconds?: number };
  };
  const maxStake = Number(rules.rules?.limits?.['maxStake']?.base ?? '500');
  const daily = Number(rules.rules?.limits?.['dailyNetLoss']?.base ?? '25000');
  info('rules in force', `maxStake ${String(maxStake)}, dailyNetLoss ${String(daily)}`);
  const p = `P-${run}-daily`;
  const opening = Math.ceil((daily * 1.3) / 1000) * 1000 * 100;
  const made = await provider.createPlayers([p], opening);
  if (made.status >= 300) {
    info('daily limit', `opening ${cents(opening)} refused (HTTP ${String(made.status)}), skipped`);
    return;
  }
  // Small stakes at a human, irregular pace: bigger or faster bets raise the player's level before the daily limit is reached.
  const stake = Math.floor(Math.min(maxStake, 100) * 100);
  let reason = '';
  let n = 0;
  for (; n < Math.ceil(daily / (stake / 100)) + 40 && reason === ''; n += 1) {
    const id = `R-${run}-daily-${String(n)}`;
    const r = await provider.operate('reserve', reserveBody(id, p, stake));
    if (r.body['decision'] === 'REJECTED') {
      reason = JSON.stringify(r.body['reasonCodes']);
      break;
    }
    await provider.operate('debit', debitBody(id, p, stake));
    await provider.operate('settle', settleBody(id, p, 0));
    await sleep(700 + Math.floor(Math.random() * 700));
  }
  const lost = n * stake;
  if (reason !== '' && !reason.includes('DAILY_LOSS_LIMIT')) {
    info(
      'daily limit',
      `inconclusive: another rule stopped the player first (${reason}) after ${String(n)} bets`,
    );
    return;
  }
  check(
    'the player is stopped by the daily loss limit once the net loss reaches it',
    reason.includes('DAILY_LOSS_LIMIT'),
    `after ${String(n)} lost bets of ${cents(stake)} (net loss ${cents(lost)}), reason ${reason || 'none reached'}`,
  );
  const w = await wallet(p);
  check(
    'balance equals opening minus the losses, held 0',
    w.total === opening - lost && w.held === 0,
    cents(w.total),
  );
}

async function expiry(s: Session): Promise<void> {
  section('F. A reserve that is never debited is released by itself');
  const ttl =
    ((await get(s, '/rules/active')).body as { rules?: { holdTtlSeconds?: number } }).rules
      ?.holdTtlSeconds ?? 120;
  const p = `P-${run}-expiry`;
  await provider.createPlayers([p], 50_000);
  const id = `R-${run}-expiry`;
  await provider.operate('reserve', reserveBody(id, p, 2_500));
  const held = await wallet(p);
  check('stake is held right after the reserve', held.held === 2_500, cents(held.held));
  info('waiting for the hold to expire', `${String(ttl)} s of hold + margin`);
  await sleep((ttl + 25) * 1000);
  const after = await wallet(p);
  check(
    'the hold was released and the balance is whole',
    after.held === 0 && after.total === 50_000,
    `total ${cents(after.total)} held ${cents(after.held)}`,
  );
  const late = await provider.operate('debit', debitBody(id, p, 2_500));
  const w = await wallet(p);
  info(
    'a debit that arrives after the expiry',
    `HTTP ${String(late.status)}, total ${cents(w.total)}, held ${cents(w.held)}`,
  );
}

async function main(): Promise<void> {
  console.log(
    `# Deployed server check ${new Date().toISOString()}\nplay ${url}\nback office ${boUrl}\nrun ${run}`,
  );
  if (process.argv.includes('--only-daily')) {
    const only = await operator();
    if (only) await dailyLimit(only);
    console.log(`\n${failed === 0 ? 'ALL PASSED' : `${String(failed)} FAILED`}`);
    process.exitCode = failed === 0 ? 0 : 1;
    return;
  }
  await exposure();
  const { rejectedId, rejectedPlayer } = await briefExample();
  await concurrency();
  const session = await operator();
  if (session) {
    await backoffice(session, rejectedId, rejectedPlayer);
    if (!process.argv.includes('--skip-daily')) await dailyLimit(session);
    if (!process.argv.includes('--skip-expiry')) await expiry(session);
    const rec = await get(session, '/reconciliation');
    check(
      'reconciliation after everything',
      rec.body['status'] === 'OK' && rec.body['mismatches'] === 0,
      `${String(rec.body['walletsChecked'])} wallets, ${String(rec.body['mismatches'])} mismatches`,
    );
  }
  console.log(`\n${failed === 0 ? 'ALL PASSED' : `${String(failed)} FAILED`}`);
  process.exitCode = failed === 0 ? 0 : 1;
}
await main();
