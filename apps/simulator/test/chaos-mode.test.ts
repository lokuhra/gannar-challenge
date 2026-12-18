import { describe, expect, it } from 'vitest';
import { createVirtualClock } from '../src/clock';
import { FULL_CHAOS, withDefaults } from '../src/config';
import { buildPlan } from '../src/plan';
import { runSimulation } from '../src/runner';
import { createFakeWallet } from './support/fake-wallet';

/** Set FAKE_WALLET_NAIVE=1 to run against a wallet with no idempotency (proves the test can fail). */
const NAIVE = process.env['FAKE_WALLET_NAIVE'] === '1';

const CONFIG = withDefaults({
  seed: 5,
  ratePerSecond: 40,
  durationMs: 10_000,
  players: 40,
  openingBalance: '300.00',
  chaos: FULL_CHAOS,
});

async function chaosRun(): Promise<{
  wallet: ReturnType<typeof createFakeWallet>;
  report: Awaited<ReturnType<typeof runSimulation>>;
}> {
  const clock = createVirtualClock();
  const wallet = createFakeWallet({ clock, naive: NAIVE });
  const report = await runSimulation(CONFIG, {
    transport: wallet.transport,
    clock,
    operator: { username: 'operator', password: 'operator-demo' },
  });
  return { wallet, report };
}

describe('CA-8: duplicates and reorders, reconciliation holds', () => {
  it('plans resends of every kind and settles before the debit', () => {
    const { bets } = buildPlan(CONFIG);
    const kinds = new Set(bets.flatMap((bet) => Object.values(bet.resends).flat()));
    expect(kinds).toEqual(new Set(['duplicate', 'after_delay', 'after_response']));
    expect(bets.filter((bet) => bet.settleBeforeDebit).length).toBeGreaterThan(20);
  });

  it('sends more requests than bets, charges each bet once and reconciles', async () => {
    const { wallet, report } = await chaosRun();
    const { bets } = buildPlan(CONFIG);
    expect(report.summary.requests).toBeGreaterThan(bets.length * 3 * 1.3);
    expect(report.summary.replays).toBeGreaterThan(50);
    expect(wallet.settleBeforeDebit()).toBeGreaterThan(10);
    for (const [reserveId, count] of wallet.ledgerChargesPerReserve()) {
      expect(count, reserveId).toBe(1);
    }
    expect(report.reconciliation.server?.status).toBe('OK');
    expect(report.reconciliation.clientMismatches).toBe(0);
    expect(report.reconciliation.clientChecked).toBeGreaterThan(20);
    expect(report.reconciliation.ok).toBe(true);
  });

  it('counts rejections by reason instead of failing the run', async () => {
    const { report } = await chaosRun();
    expect(report.summary.rejected).toBeGreaterThan(0);
    expect(report.summary.rejectedByReason['INSUFFICIENT_FUNDS']).toBeGreaterThan(0);
    expect(Object.keys(report.summary.errors)).toEqual([]);
  });

  it('flags a mismatch when the wallet charges twice (detector self-check)', async () => {
    const clock = createVirtualClock();
    const wallet = createFakeWallet({ clock, naive: true });
    const report = await runSimulation(CONFIG, {
      transport: wallet.transport,
      clock,
      operator: { username: 'operator', password: 'operator-demo' },
    });
    expect(report.reconciliation.ok).toBe(false);
    expect(report.reconciliation.server?.status).toBe('MISMATCH');
    expect(report.reconciliation.clientMismatches).toBeGreaterThan(0);
  });
});
