import { BalanceSchema, ReconciliationSchema } from 'contracts';
import { createLimiter } from './limiter';
import type { Transport } from './transport';

export interface ReconciliationReport {
  /** Server-side invariant check (`GET /v1/backoffice/reconciliation`); null without operator credentials or on failure. */
  server: { status: 'OK' | 'MISMATCH'; mismatches: number; negativeBalances: number } | null;
  serverError?: string;
  /** Wallets whose balance differs from baseline - stakes + payouts as the simulator tracked them. */
  clientMismatches: number;
  clientChecked: number;
  clientSkipped: number;
  ok: boolean;
}

/** What the simulator expects of one player's wallet once every bet is complete. */
export interface ExpectedWallet {
  playerId: string;
  total: bigint;
  /** False when a request of the player failed, so the simulator cannot know the truth. */
  conclusive: boolean;
}

export async function fetchServerReconciliation(
  transport: Transport,
  operator: { username: string; password: string },
): Promise<Pick<ReconciliationReport, 'server' | 'serverError'>> {
  const login = await transport({
    method: 'POST',
    path: '/v1/backoffice/auth/login',
    body: operator,
  });
  const cookie = login.headers['set-cookie']?.split(';')[0];
  if (login.status !== 200 || !cookie)
    return { server: null, serverError: `login failed (${String(login.status)})` };
  const response = await transport({
    method: 'GET',
    path: '/v1/backoffice/reconciliation',
    headers: { cookie },
  });
  const parsed = ReconciliationSchema.safeParse(response.body);
  if (response.status !== 200 || !parsed.success) {
    return { server: null, serverError: `reconciliation failed (${String(response.status)})` };
  }
  const { status, mismatches, negativeBalances } = parsed.data;
  return { server: { status, mismatches, negativeBalances } };
}

export async function checkWallets(
  transport: Transport,
  expected: readonly ExpectedWallet[],
  limit: number,
): Promise<Pick<ReconciliationReport, 'clientMismatches' | 'clientChecked' | 'clientSkipped'>> {
  const run = createLimiter(limit);
  let mismatches = 0;
  let checked = 0;
  const conclusive = expected.filter((wallet) => wallet.conclusive);
  await Promise.all(
    conclusive.map((wallet) =>
      run(async () => {
        const response = await transport({
          method: 'GET',
          path: `/v1/demo/players/${wallet.playerId}/wallet`,
        });
        const balance = BalanceSchema.safeParse(response.body);
        checked += 1;
        const [whole = '0', cents = '00'] = balance.success ? balance.data.total.split('.') : [];
        const total = BigInt(`${whole}${cents}`);
        const held = balance.success ? balance.data.held : '';
        if (!balance.success || total !== wallet.total || held !== '0.00') mismatches += 1;
      }),
    ),
  );
  return {
    clientMismatches: mismatches,
    clientChecked: checked,
    clientSkipped: expected.length - conclusive.length,
  };
}

export function isReconciled(report: Omit<ReconciliationReport, 'ok'>): boolean {
  const server =
    report.server === null ||
    (report.server.status === 'OK' &&
      report.server.mismatches === 0 &&
      report.server.negativeBalances === 0);
  return server && report.clientMismatches === 0;
}
