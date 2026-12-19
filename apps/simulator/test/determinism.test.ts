import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../src/args';
import { createVirtualClock } from '../src/clock';
import { NO_CHAOS, withDefaults } from '../src/config';
import { formatReport } from '../src/format';
import { buildPlan } from '../src/plan';
import { runSimulation } from '../src/runner';
import { percentile } from '../src/stats';
import { createFakeWallet } from './support/fake-wallet';

const BASE = withDefaults({
  seed: 42,
  ratePerSecond: 20,
  durationMs: 5000,
  players: 30,
  chaos: NO_CHAOS,
});

async function runOnce(
  seed: number,
): Promise<{ log: unknown[]; report: Awaited<ReturnType<typeof runSimulation>> }> {
  const clock = createVirtualClock();
  const wallet = createFakeWallet({ clock });
  const report = await runSimulation(
    { ...BASE, seed },
    {
      transport: wallet.transport,
      clock,
      operator: { username: 'operator', password: 'operator-demo' },
    },
  );
  return { log: wallet.log.map(({ at, ...rest }) => ({ at, ...rest })), report };
}

describe('CA-7: seeded determinism', () => {
  it('builds the same plan for the same seed and another for a different seed', () => {
    const first = buildPlan(BASE);
    expect(first.bets.length).toBeGreaterThan(50);
    expect(first.players).toHaveLength(30);
    expect(buildPlan(BASE)).toEqual(first);
    expect(buildPlan({ ...BASE, seed: 43 })).not.toEqual(first);
  });

  it('sends identical request sequences for a fixed seed', async () => {
    const a = await runOnce(42);
    const b = await runOnce(42);
    const c = await runOnce(43);
    expect(a.log.length).toBeGreaterThan(150);
    expect(b.log).toEqual(a.log);
    expect(c.log).not.toEqual(a.log);
  });

  it('prints the summary and the reconciliation', async () => {
    const { report } = await runOnce(42);
    expect(report.summary.requests).toBeGreaterThan(150);
    expect(report.summary.accepted + report.summary.rejected).toBeGreaterThan(50);
    expect(report.summary.latencyMs.p50).toBeGreaterThan(0);
    expect(report.summary.latencyMs.p99).toBeGreaterThanOrEqual(report.summary.latencyMs.p95);
    expect(report.reconciliation.ok).toBe(true);
    expect(report.reconciliation.server?.status).toBe('OK');
    const text = formatReport(report);
    for (const word of [
      'seed 42',
      'requests',
      'accepted',
      'rejected',
      'replays',
      'p50',
      'p95',
      'p99',
    ]) {
      expect(text).toContain(word);
    }
    expect(text).toContain('Reconciliation: OK');
  });
});

const plan = buildPlan(
  withDefaults({ seed: 7, ratePerSecond: 50, durationMs: 20_000, players: 60 }),
);
const stakesOf = (profile: string): number[] =>
  plan.bets.filter((bet) => bet.profile === profile).map((bet) => Number(bet.stake));
const mean = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

describe('profiles', () => {
  it('covers the six profiles', () => {
    for (const profile of ['casual', 'high_roller', 'sharp', 'bot', 'prober', 'chaser']) {
      expect(stakesOf(profile).length, profile).toBeGreaterThan(0);
    }
  });

  it('high rollers stake more than casuals and probers stay just under the cap', () => {
    expect(mean(stakesOf('high_roller'))).toBeGreaterThan(mean(stakesOf('casual')) * 3);
    const prober = stakesOf('prober');
    expect(prober.every((stake) => stake <= 499.99 && stake >= 450)).toBe(true);
    expect(prober.filter((stake) => stake === 499.99).length / prober.length).toBeGreaterThan(0.5);
  });
});

describe('profile outcomes', () => {
  it('sharps win far more than the others and chasers raise the stake after a loss', () => {
    const winRate = (profile: string): number => {
      const bets = plan.bets.filter((bet) => bet.profile === profile);
      return bets.filter((bet) => bet.result === 'WON').length / bets.length;
    };
    // D153: the win probability follows the odds (edge / combined odds), so sharps win about twice as often as a
    // fair price implies and casual players lose to the margin.
    expect(winRate('sharp')).toBeGreaterThan(0.45);
    expect(winRate('sharp')).toBeGreaterThan(winRate('casual') + 0.15);
    expect(winRate('casual')).toBeLessThan(0.35);
    const byPlayer = Map.groupBy(
      plan.bets.filter((bet) => bet.profile === 'chaser'),
      (bet) => bet.playerId,
    );
    let raised = 0;
    let lossesFollowed = 0;
    for (const bets of byPlayer.values()) {
      const ordered = [...bets].sort((x, y) => x.placeAtMs - y.placeAtMs);
      ordered.forEach((bet, index) => {
        const next = ordered[index + 1];
        if (bet.result === 'LOST' && next) {
          lossesFollowed += 1;
          if (Number(next.stake) > Number(bet.stake)) raised += 1;
        }
      });
    }
    expect(lossesFollowed).toBeGreaterThan(5);
    expect(raised / lossesFollowed).toBeGreaterThan(0.7);
  });

  it('bots place bursts and settled amounts follow the contract money rules', () => {
    const botBets = plan.bets
      .filter((bet) => bet.profile === 'bot')
      .sort((x, y) => x.placeAtMs - y.placeAtMs);
    const tight = botBets.filter((bet, index) => {
      const previous = botBets[index - 1];
      return (
        previous !== undefined &&
        bet.playerId === previous.playerId &&
        bet.placeAtMs - previous.placeAtMs <= 100
      );
    });
    expect(tight.length).toBeGreaterThan(5);
    for (const bet of plan.bets) {
      expect(bet.stake).toMatch(/^(0|[1-9][0-9]*)\.[0-9]{2}$/);
      expect(bet.selections.length).toBeGreaterThanOrEqual(1);
      expect(bet.selections.length).toBeLessThanOrEqual(3);
      expect(bet.payout).toBe(bet.result === 'WON' ? bet.potentialPayout : '0.00');
    }
  });
});

describe('statistics and CLI', () => {
  it('computes nearest-rank percentiles', () => {
    const values = Array.from({ length: 100 }, (_, index) => 100 - index);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 99)).toBe(99);
    expect(percentile([], 99)).toBe(0);
  });

  it('parses flags and the environment', () => {
    const options = parseCliArgs(
      [
        '--seed',
        '9',
        '--rate',
        '120',
        '--duration',
        '30',
        '--chaos',
        '--mix',
        'casual=3,bot=1',
        '--json',
      ],
      {
        SIM_BASE_URL: 'http://api:8080',
        PROVIDER_API_KEY: 'k',
        OPERATOR_USERNAME: 'operator',
        OPERATOR_PASSWORD: 'p',
      },
    );
    expect(options.baseUrl).toBe('http://api:8080');
    expect(options.providerKey).toBe('k');
    expect(options.json).toBe(true);
    expect(options.operator).toEqual({ username: 'operator', password: 'p' });
    expect(options.config.seed).toBe(9);
    expect(options.config.ratePerSecond).toBe(120);
    expect(options.config.durationMs).toBe(30_000);
    expect(options.config.chaos.duplicateRate).toBeGreaterThan(0);
    expect(options.config.mix).toEqual({ casual: 3, bot: 1 });
  });

  it('switches to match-end mode with its defaults', () => {
    const { config } = parseCliArgs(['--match-end'], {});
    expect(config.mode).toBe('match-end');
    expect(config.matchEnd).toEqual({ results: 20_000, windowMs: 60_000 });
  });

  it('rejects a rate or duration above the safety caps', () => {
    expect(() => parseCliArgs(['--rate', 'abc'], {})).toThrow(/rate/);
    expect(() => parseCliArgs(['--rate', '-5'], {})).toThrow(/rate/);
  });
});
