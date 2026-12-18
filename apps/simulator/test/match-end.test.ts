import { describe, expect, it } from 'vitest';
import { createVirtualClock } from '../src/clock';
import { NO_CHAOS, withDefaults } from '../src/config';
import { runSimulation } from '../src/runner';
import { createFakeWallet } from './support/fake-wallet';

async function matchEnd(
  results: number,
  windowMs: number,
): Promise<{
  settleTimes: number[];
  report: Awaited<ReturnType<typeof runSimulation>>;
}> {
  const clock = createVirtualClock();
  const wallet = createFakeWallet({ clock, stakeCapMinor: 1_000_000n });
  const report = await runSimulation(
    withDefaults({
      seed: 3,
      mode: 'match-end',
      players: 200,
      openingBalance: '100000.00',
      mix: { casual: 1, sharp: 1 },
      chaos: NO_CHAOS,
      matchEnd: { results, windowMs },
      durationMs: 5000,
    }),
    {
      transport: wallet.transport,
      clock,
      operator: { username: 'operator', password: 'operator-demo' },
    },
  );
  const settleTimes = wallet.log
    .filter((entry) => entry.path === '/v1/wallet/settle')
    .map((entry) => entry.at);
  return { settleTimes, report };
}

describe('match-end mode', () => {
  it('delivers all results inside the window, evenly, after the warm-up', async () => {
    const { settleTimes, report } = await matchEnd(600, 6000);
    expect(settleTimes).toHaveLength(600);
    const first = Math.min(...settleTimes);
    const last = Math.max(...settleTimes);
    expect(last - first).toBeGreaterThan(5000);
    expect(last - first).toBeLessThanOrEqual(6100);
    const firstSecond = settleTimes.filter((time) => time < first + 1000).length;
    expect(firstSecond).toBeGreaterThan(80);
    expect(firstSecond).toBeLessThan(120);
    expect(report.reconciliation.ok).toBe(true);
  });

  it('handles 20,000 results in 60 s (virtual time) and reconciles', async () => {
    const { settleTimes, report } = await matchEnd(20_000, 60_000);
    expect(settleTimes).toHaveLength(20_000);
    expect(Math.max(...settleTimes) - Math.min(...settleTimes)).toBeLessThanOrEqual(60_500);
    expect(report.reconciliation.ok).toBe(true);
    expect(report.reconciliation.server?.status).toBe('OK');
  }, 120_000);
});
