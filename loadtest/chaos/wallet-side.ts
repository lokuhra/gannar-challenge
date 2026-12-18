// Wallet-side facts of a crash-test run (T15), read straight from the stack's Postgres in one SQL
// snapshot (psql in the container), plus the API's own reconciliation over HTTP.
import type { Plan } from './plan.ts';
import { sqlJson } from './stack.ts';
import type { WalletRow, WalletSide } from './verdict.ts';

interface RawSide {
  wallets: [string, string, string, string, string, string][] | null;
  settled: Record<string, number> | null;
  openBets: number;
  payouts: string;
  duplicateLedgerRows: number;
  payoutMismatches: number;
  settleKeys: number;
  debitKeys: number;
  eventLiability: string;
  parkedOrDeadLettered: number;
  riskPending: number;
  riskReserves: number;
  riskSettles: number;
}

/** How long the read waits for the risk sweeper to apply the events of killed replicas. */
const RISK_SWEEP_WAIT_MS = 30_000;

/** Run ids are base-36 timestamps, so the LIKE patterns below need no escaping. */
function sideSql(runId: string): string {
  if (!/^[a-z0-9]+$/.test(runId)) throw new Error(`unexpected run id ${runId}`);
  const bets = `'CH-${runId}-B%'`;
  const players = `'CH-${runId}-P%'`;
  return `
WITH ledger_sums AS (
  SELECT player_id, sum(balance_delta) AS b, sum(held_delta) AS h
  FROM ledger WHERE player_id LIKE ${players} GROUP BY player_id
),
payout_rows AS (
  SELECT reserve_id, sum(balance_delta) AS paid
  FROM ledger WHERE reserve_id LIKE ${bets} AND kind = 'PAYOUT' GROUP BY reserve_id
)
SELECT json_build_object(
  'wallets', (SELECT json_agg(json_build_array(w.player_id, w.balance::text, w.held::text,
      w.exposure::text, (w.opening_balance + coalesce(l.b, 0))::text, coalesce(l.h, 0)::text))
    FROM wallets w LEFT JOIN ledger_sums l USING (player_id) WHERE w.player_id LIKE ${players}),
  'settled', (SELECT json_object_agg(r, n) FROM (SELECT settle_result::text AS r, count(*) AS n
    FROM bets WHERE reserve_id LIKE ${bets} AND state = 'SETTLED' GROUP BY 1) s),
  'openBets', (SELECT count(*) FROM bets WHERE reserve_id LIKE ${bets} AND state <> 'SETTLED'),
  'payouts', (SELECT coalesce(sum(paid), 0)::text FROM payout_rows),
  'duplicateLedgerRows', (SELECT count(*) FROM (SELECT 1 FROM ledger WHERE reserve_id LIKE ${bets}
    GROUP BY reserve_id, kind HAVING count(*) > 1) d),
  'payoutMismatches', (SELECT count(*) FROM bets b LEFT JOIN payout_rows p USING (reserve_id)
    WHERE b.reserve_id LIKE ${bets} AND coalesce(b.payout, 0) <> coalesce(p.paid, 0)),
  'settleKeys', (SELECT count(*) FROM operations
    WHERE operation = 'SETTLE' AND reserve_id LIKE ${bets} AND http_status = 200),
  'debitKeys', (SELECT count(*) FROM operations
    WHERE operation = 'DEBIT' AND reserve_id LIKE ${bets} AND http_status = 200),
  'eventLiability', (SELECT coalesce(sum(used), 0)::text FROM event_liability
    WHERE event_id LIKE 'E-CH-${runId}-%'),
  'parkedOrDeadLettered', (SELECT (SELECT count(*) FROM inbox_events WHERE reserve_id LIKE ${bets})
    + (SELECT count(*) FROM dead_letters WHERE reserve_id LIKE ${bets})
    + (SELECT count(*) FROM tombstones WHERE reserve_id LIKE ${bets})),
  'riskPending', (SELECT count(*) FROM risk_outbox WHERE player_id LIKE ${players}),
  'riskReserves', (SELECT coalesce(sum((counters ->> 'stakeSample')::int), 0)
    FROM player_risk WHERE player_id LIKE ${players}),
  'riskSettles', (SELECT coalesce(sum(jsonb_array_length(counters -> 'settled')), 0)
    FROM player_risk WHERE player_id LIKE ${players})
)`;
}

async function serverReconciliation(
  baseUrl: string,
  cookie: string,
): Promise<WalletSide['server']> {
  const response = await fetch(`${baseUrl}/v1/backoffice/reconciliation`, { headers: { cookie } });
  if (!response.ok) return null;
  const body = (await response.json()) as Record<string, unknown>;
  return {
    status: String(body['status']),
    mismatches: Number(body['mismatches']),
    negativeBalances: Number(body['negativeBalances']),
    exposureBreaches: Number(body['exposureBreaches']),
  };
}

export async function readWalletSide(
  plan: Plan,
  baseUrl: string,
  cookie: string,
): Promise<WalletSide> {
  // The risk sweeper (every 2 s, events older than 3 s) applies what the killed replicas left.
  const statement = sideSql(plan.runId).replace(/\s+/g, ' ');
  let raw = await sqlJson<RawSide>(statement);
  for (let waited = 0; raw.riskPending > 0 && waited < RISK_SWEEP_WAIT_MS; waited += 2_000) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    raw = await sqlJson<RawSide>(statement);
  }
  const wallets = new Map<string, WalletRow>(
    (raw.wallets ?? []).map(([playerId, balance, held, exposure, ledgerBalance, ledgerHeld]) => [
      playerId,
      {
        balance: BigInt(balance),
        held: BigInt(held),
        exposure: BigInt(exposure),
        ledgerBalance: BigInt(ledgerBalance),
        ledgerHeld: BigInt(ledgerHeld),
      },
    ]),
  );
  const settled = raw.settled ?? {};
  return {
    wallets,
    settled: { WON: settled['WON'] ?? 0, LOST: settled['LOST'] ?? 0, VOID: settled['VOID'] ?? 0 },
    openBets: raw.openBets,
    payouts: BigInt(raw.payouts),
    duplicateLedgerRows: raw.duplicateLedgerRows,
    payoutMismatches: raw.payoutMismatches,
    settleKeys: raw.settleKeys,
    debitKeys: raw.debitKeys,
    eventLiability: BigInt(raw.eventLiability),
    parkedOrDeadLettered: raw.parkedOrDeadLettered,
    risk: { pending: raw.riskPending, reserves: raw.riskReserves, settles: raw.riskSettles },
    server: await serverReconciliation(baseUrl, cookie),
  };
}
