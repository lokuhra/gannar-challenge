import type { ReasonCode, RuleSet, SignalCode, SignalValue } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { effectiveLimits, levelForScore } from '../../src/risk/levels';
import {
  EMPTY_COUNTERS,
  recordReserve,
  recordSettlement,
  type ReserveObservation,
  type RiskCounters,
} from '../../src/risk/risk-counters';
import { evaluateSignals, scoreOf } from '../../src/risk/signals';
import { useTestDatabase } from '../db/test-database';
import { loadRuleSet } from '../wallet/reserve-helpers';
import {
  expectAllAccepted,
  playBet,
  playBets,
  pointsOf,
  publishProfileRules,
  richPlayer,
  riskHarness,
  SECOND,
  storedRisk,
  type ProfileBet,
  type RiskHarness,
} from './risk-helpers';

// spec 002 CA-4: each signal contributes exactly its points at its thresholds; the score maps to
// the right level; multipliers scale limits. Then every signal is shown on the simulator profile
// it targets (apps/simulator/src/plan.ts), and a casual player stays LOW.
const db = useTestDatabase();
let rules: RuleSet;
/** Reserve/settle services with risk wiring and a manual clock, shared by the profile tests. */
let harness: RiskHarness;

const T0 = Date.parse('2026-12-18T12:00:00.000Z');

beforeAll(async () => {
  rules = await loadRuleSet(db.pool, 1);
  await publishProfileRules(db.pool);
  harness = riskHarness(db.pool);
});

/** One reserve request: 10.00 pre-match at 2.00, accepted, at `T0` unless overridden. */
function observation(overrides: Partial<ReserveObservation> = {}): ReserveObservation {
  return {
    stakeMinor: 1_000n,
    oddsScaled: [200n],
    isLive: false,
    reasonCodes: [],
    atMs: T0,
    ...overrides,
  };
}

/** Records `count` requests built by `build(index)` on top of `start`. */
function requests(
  count: number,
  build: (index: number) => Partial<ReserveObservation> = () => ({}),
  start: RiskCounters = EMPTY_COUNTERS,
): RiskCounters {
  let counters = start;
  for (let index = 0; index < count; index += 1) {
    counters = recordReserve(counters, observation(build(index)), rules);
  }
  return counters;
}

function signal(counters: RiskCounters, code: SignalCode, nowMs = T0): SignalValue {
  const found = evaluateSignals(counters, rules, nowMs).find((value) => value.code === code);
  if (!found) throw new Error(`signal ${code} not evaluated`);
  return found;
}

const pointsAt = (counters: RiskCounters, code: SignalCode, nowMs = T0): number =>
  signal(counters, code, nowMs).points;

describe('spec 002 CA-4: STAKE_SPIKE (stake vs player EWMA, >= 5 bets of history)', () => {
  /** Five bets of 10.00 make the EWMA exactly 10.00; then one bet of `stake` cents. */
  const afterFiveTens = (stakeMinor: bigint): RiskCounters =>
    recordReserve(requests(5), observation({ stakeMinor }), rules);

  it('4.999x is 0 points, 5x is 20, 9.999x is 20, 10x is 35', () => {
    expect(pointsAt(afterFiveTens(4_999n), 'STAKE_SPIKE')).toBe(0);
    expect(pointsAt(afterFiveTens(5_000n), 'STAKE_SPIKE')).toBe(20);
    expect(pointsAt(afterFiveTens(9_999n), 'STAKE_SPIKE')).toBe(20);
    expect(pointsAt(afterFiveTens(10_000n), 'STAKE_SPIKE')).toBe(35);
    expect(signal(afterFiveTens(10_000n), 'STAKE_SPIKE')).toMatchObject({
      value: 10,
      threshold: 10,
    });
  });

  it('needs 5 bets of history: a 10x stake after 4 bets is 0 points', () => {
    const afterFour = recordReserve(requests(4), observation({ stakeMinor: 10_000n }), rules);
    expect(pointsAt(afterFour, 'STAKE_SPIKE')).toBe(0);
  });
});

describe('spec 002 CA-4: SHARP_PROFIT (profit ratio of the last 50 settled, >= 20 settled)', () => {
  /** `count` settled bets of 1.00 whose payouts add up to `totalPayout` cents (first one takes the rest). */
  function settled(count: number, totalPayout: bigint): RiskCounters {
    let counters = EMPTY_COUNTERS;
    for (let index = 0; index < count; index += 1) {
      const payoutMinor = index === 0 ? totalPayout : 0n;
      counters = recordSettlement(counters, {
        stakeMinor: 100n,
        payoutMinor,
        result: payoutMinor > 0n ? 'WON' : 'LOST',
      });
    }
    return counters;
  }

  it('ratio 0.4995 is 0 points, 0.5 is 25, 0.9995 is 25, 1.0 is 40', () => {
    // 20 bets of 1.00 staked = 20.00; profit ratio = (payouts - 20.00) / 20.00.
    expect(pointsAt(settled(20, 2_999n), 'SHARP_PROFIT')).toBe(0);
    expect(pointsAt(settled(20, 3_000n), 'SHARP_PROFIT')).toBe(25);
    expect(pointsAt(settled(20, 3_999n), 'SHARP_PROFIT')).toBe(25);
    expect(pointsAt(settled(20, 4_000n), 'SHARP_PROFIT')).toBe(40);
  });

  it('needs 20 settled bets; VOID results do not count', () => {
    expect(pointsAt(settled(19, 100_000n), 'SHARP_PROFIT')).toBe(0);
    const withVoid = recordSettlement(settled(19, 100_000n), {
      stakeMinor: 100n,
      payoutMinor: 100n,
      result: 'VOID',
    });
    expect(pointsAt(withVoid, 'SHARP_PROFIT')).toBe(0);
  });

  it('only the last 50 settled bets count', () => {
    const winner = settled(20, 100_000n);
    let counters = winner;
    for (let index = 0; index < 50; index += 1) {
      counters = recordSettlement(counters, { stakeMinor: 100n, payoutMinor: 0n, result: 'LOST' });
    }
    expect(pointsAt(winner, 'SHARP_PROFIT')).toBe(40);
    expect(pointsAt(counters, 'SHARP_PROFIT')).toBe(0);
  });
});

describe('spec 002 CA-4: LIVE_HEAVY (live share of the last 50 bets, >= 10 bets)', () => {
  it('7 of 10 live is 0 points, 8 of 10 is 10', () => {
    expect(
      pointsAt(
        requests(10, (i) => ({ isLive: i < 7 })),
        'LIVE_HEAVY',
      ),
    ).toBe(0);
    expect(
      pointsAt(
        requests(10, (i) => ({ isLive: i < 8 })),
        'LIVE_HEAVY',
      ),
    ).toBe(10);
  });

  it('needs 10 bets: 9 live bets are 0 points', () => {
    expect(
      pointsAt(
        requests(9, () => ({ isLive: true })),
        'LIVE_HEAVY',
      ),
    ).toBe(0);
  });
});

describe('spec 002 CA-4: BURST_CADENCE (bets in 10 s)', () => {
  const burst = (count: number): RiskCounters => requests(count, (i) => ({ atMs: T0 + i * 100 }));
  const lastOf = (count: number): number => T0 + (count - 1) * 100;

  it('9 bets is 0 points, 10 is 15, 19 is 15, 20 is 30', () => {
    expect(pointsAt(burst(9), 'BURST_CADENCE', lastOf(9))).toBe(0);
    expect(pointsAt(burst(10), 'BURST_CADENCE', lastOf(10))).toBe(15);
    expect(pointsAt(burst(19), 'BURST_CADENCE', lastOf(19))).toBe(15);
    expect(pointsAt(burst(20), 'BURST_CADENCE', lastOf(20))).toBe(30);
  });

  it('a bet exactly 10 s old is outside the window', () => {
    const counters = requests(10, (i) => ({ atMs: T0 + i * 1_000 }));
    expect(pointsAt(counters, 'BURST_CADENCE', T0 + 9_000)).toBe(15);
    expect(pointsAt(counters, 'BURST_CADENCE', T0 + 10_000)).toBe(0);
  });
});

describe('spec 002 CA-4: LIMIT_PROBING (limit rejections in 5 min)', () => {
  const rejectedAbove = (index: number): Partial<ReserveObservation> => ({
    atMs: T0 + index * 60_000,
    reasonCodes: ['STAKE_ABOVE_MAX'],
  });

  it('2 limit rejections are 0 points, 3 are 20', () => {
    expect(pointsAt(requests(2, rejectedAbove), 'LIMIT_PROBING', T0 + 60_000)).toBe(0);
    expect(pointsAt(requests(3, rejectedAbove), 'LIMIT_PROBING', T0 + 120_000)).toBe(20);
  });

  it('counts only limit rejections: insufficient funds or bad data are not probing', () => {
    const notLimits: ReasonCode[][] = [
      ['INSUFFICIENT_FUNDS'],
      ['PAYOUT_MISMATCH'],
      ['ODDS_OUT_OF_RANGE'],
    ];
    const counters = requests(3, (i) => ({ reasonCodes: notLimits[i] ?? [] }));
    expect(pointsAt(counters, 'LIMIT_PROBING')).toBe(0);
  });

  it('a rejection exactly 5 min old is outside the window', () => {
    const counters = requests(3, (i) => ({
      atMs: T0 + i * 100_000,
      reasonCodes: ['PAYOUT_ABOVE_MAX'],
    }));
    expect(pointsAt(counters, 'LIMIT_PROBING', T0 + 299_999)).toBe(20);
    expect(pointsAt(counters, 'LIMIT_PROBING', T0 + 300_000)).toBe(0);
  });
});

describe('spec 002 CA-4: LONGSHOT_ACCA (combined odds >= 50 share of the last 50, >= 10 bets)', () => {
  // 5.00 x 10.00 = 50.00 exactly; 4.99 x 10.00 = 49.90.
  const atOdds = (longshots: number, odds: bigint[]) => (i: number) => ({
    oddsScaled: i < longshots ? odds : [200n],
  });

  it('4 of 10 is 0 points, 5 of 10 is 10; combined 49.90 is not a longshot', () => {
    expect(pointsAt(requests(10, atOdds(4, [500n, 1_000n])), 'LONGSHOT_ACCA')).toBe(0);
    expect(pointsAt(requests(10, atOdds(5, [500n, 1_000n])), 'LONGSHOT_ACCA')).toBe(10);
    expect(pointsAt(requests(10, atOdds(5, [499n, 1_000n])), 'LONGSHOT_ACCA')).toBe(0);
  });

  it('needs 10 bets', () => {
    expect(pointsAt(requests(9, atOdds(9, [5_000n])), 'LONGSHOT_ACCA')).toBe(0);
  });
});

describe('spec 002 CA-4: HIGH_REJECT_RATIO (rejected share of the last 20, >= 10 requests)', () => {
  const rejected = (count: number) => (i: number) => ({
    reasonCodes: i < count ? (['INSUFFICIENT_FUNDS'] as ReasonCode[]) : [],
  });

  it('4 of 10 is 0 points, 5 of 10 is 10; 9 requests are not enough', () => {
    expect(pointsAt(requests(10, rejected(4)), 'HIGH_REJECT_RATIO')).toBe(0);
    expect(pointsAt(requests(10, rejected(5)), 'HIGH_REJECT_RATIO')).toBe(10);
    expect(pointsAt(requests(9, rejected(9)), 'HIGH_REJECT_RATIO')).toBe(0);
  });

  it('only the last 20 requests count', () => {
    const counters = requests(20, () => ({}), requests(10, rejected(10)));
    expect(pointsAt(counters, 'HIGH_REJECT_RATIO')).toBe(0);
  });

  it('a PLAYER_BLOCKED rejection is a consequence of the level, not pushing: it does not count', () => {
    const blocked = requests(10, () => ({ reasonCodes: ['PLAYER_BLOCKED'] }));
    expect(pointsAt(blocked, 'HIGH_REJECT_RATIO')).toBe(0);
  });
});

describe('spec 002 CA-4: score, levels and multipliers', () => {
  it('a disabled signal contributes 0 points', () => {
    const disabled: RuleSet = {
      ...rules,
      signals: { ...rules.signals, LIVE_HEAVY: { ...rules.signals.LIVE_HEAVY, isEnabled: false } },
    };
    const counters = requests(10, () => ({ isLive: true }));
    const live = evaluateSignals(counters, disabled, T0).find((s) => s.code === 'LIVE_HEAVY');
    expect(live?.points).toBe(0);
  });

  it('reports all seven signals; the score is the sum of points, capped at 100', () => {
    const counters = requests(20, (i) => ({ atMs: T0 + i * 100, isLive: true }));
    const signals = evaluateSignals(counters, rules, T0 + 1_900);
    expect(signals.map((s) => s.code)).toEqual([
      'STAKE_SPIKE',
      'SHARP_PROFIT',
      'LIVE_HEAVY',
      'BURST_CADENCE',
      'LIMIT_PROBING',
      'LONGSHOT_ACCA',
      'HIGH_REJECT_RATIO',
    ]);
    expect(scoreOf(signals)).toBe(40);
    const maxed = signals.map((s) => ({ ...s, points: 60 }));
    expect(scoreOf(maxed)).toBe(100);
  });

  it('maps the score to the level at the v1 boundaries', () => {
    const levels = [0, 24, 25, 49, 50, 74, 75, 100].map((score) => levelForScore(score, rules));
    expect(levels).toEqual([
      'LOW',
      'LOW',
      'MEDIUM',
      'MEDIUM',
      'HIGH',
      'HIGH',
      'BLOCKED',
      'BLOCKED',
    ]);
  });
});

describe('spec 002 CA-4: multipliers scale limits', () => {
  it('scales the money and count limits by the level multiplier (rounded down); BLOCKED is 0', () => {
    expect(effectiveLimits(rules, 'LOW')).toMatchObject({
      STAKE_ABOVE_MAX: '500.00',
      PAYOUT_ABOVE_MAX: '50000.00',
      PLAYER_EXPOSURE_LIMIT: '100000.00',
      VELOCITY_LIMIT: '20',
    });
    expect(effectiveLimits(rules, 'MEDIUM')).toMatchObject({
      STAKE_ABOVE_MAX: '250.00',
      PAYOUT_ABOVE_MAX: '25000.00',
      VELOCITY_LIMIT: '10',
    });
    expect(effectiveLimits(rules, 'HIGH')).toMatchObject({
      STAKE_ABOVE_MAX: '100.00',
      PLAYER_EXPOSURE_LIMIT: '20000.00',
      VELOCITY_LIMIT: '4',
    });
    expect(effectiveLimits(rules, 'BLOCKED')).toMatchObject({
      STAKE_ABOVE_MAX: '0.00',
      VELOCITY_LIMIT: '0',
    });
    // Minimum stake is never scaled (scaling a minimum down would loosen it, D103).
    expect(effectiveLimits(rules, 'HIGH').STAKE_BELOW_MIN).toBe('0.10');
  });
});

// ---------------------------------------------------------------- simulator profiles (database)

/** Repeats `pattern` cyclically to `count` bets. */
function cycle<T>(count: number, pattern: (index: number) => T): T[] {
  return Array.from({ length: count }, (_, index) => pattern(index));
}

const pick = <T>(values: readonly T[], index: number): T => {
  const value = values[index % values.length];
  if (value === undefined) throw new Error('empty pattern');
  return value;
};

describe('spec 002 CA-4: a casual player stays LOW', () => {
  it('30 bets of normal stakes on mixed markets, some live, mostly lost: LOW throughout', async () => {
    const playerId = await richPlayer(db.pool, 'casual');
    const stakes = ['10.00', '15.00', '8.00', '20.00', '12.00', '5.00'];
    const odds = ['1.80', '2.40', '3.10', '1.55', '2.05'];
    const bets = cycle<ProfileBet>(30, (i) => ({
      stake: pick(stakes, i),
      odds:
        i % 10 === 9
          ? ['15.00']
          : i % 4 === 3
            ? [pick(odds, i), pick(odds, i + 1)]
            : [pick(odds, i)],
      isLive: i % 5 === 0,
      // About a third won, never the 15.00 longshot: a losing player overall (profit ratio < 0).
      result: i % 3 === 1 && i % 10 !== 9 ? 'WON' : 'LOST',
      gapMs: 90 * SECOND,
    }));
    const levels: string[] = [];
    for (const bet of bets) {
      const response = await playBet(harness, playerId, bet);
      expect(response.decision).toBe('ACCEPTED');
      levels.push((await storedRisk(db.pool, playerId)).effectiveLevel);
    }
    expect(new Set(levels)).toEqual(new Set(['LOW']));
    const risk = await storedRisk(db.pool, playerId);
    expect(risk.score).toBeLessThan(25);
    expect(risk.signals).toHaveLength(7);
  });
});

describe('spec 002 CA-4: each signal flags the simulator profile it targets (sharp, bot, prober)', () => {
  it('sharp (wins 85% on singles) -> SHARP_PROFIT once 20 bets are settled, level MEDIUM', async () => {
    const playerId = await richPlayer(db.pool, 'sharp');
    const odds = ['2.10', '2.60', '3.00', '1.90', '2.40'];
    const bets = cycle<ProfileBet>(25, (i) => ({
      stake: pick(['50.00', '70.00', '90.00', '60.00'], i),
      odds: [pick(odds, i)],
      result: i % 7 === 6 ? 'LOST' : 'WON',
      gapMs: 2 * 60 * SECOND,
    }));
    expectAllAccepted(await playBets(harness, playerId, bets.slice(0, 19)));
    expect(pointsOf(await storedRisk(db.pool, playerId), 'SHARP_PROFIT')).toBe(0);
    expectAllAccepted(await playBets(harness, playerId, bets.slice(19)));
    const risk = await storedRisk(db.pool, playerId);
    expect(pointsOf(risk, 'SHARP_PROFIT')).toBe(40);
    expect(risk.level).toBe('MEDIUM');
  });

  it('bot (bursts of live singles) -> BURST_CADENCE and LIVE_HEAVY, level MEDIUM', async () => {
    const playerId = await richPlayer(db.pool, 'bot');
    const bets = cycle<ProfileBet>(20, (i) => ({
      stake: pick(['1.00', '2.50', '4.00', '5.00'], i),
      odds: ['1.90'],
      isLive: i % 10 !== 0,
      gapMs: 300,
    }));
    expectAllAccepted(await playBets(harness, playerId, bets.slice(0, 9)));
    expect(pointsOf(await storedRisk(db.pool, playerId), 'BURST_CADENCE')).toBe(0);
    expectAllAccepted(await playBets(harness, playerId, bets.slice(9)));
    const risk = await storedRisk(db.pool, playerId);
    expect(pointsOf(risk, 'BURST_CADENCE')).toBe(30);
    expect(pointsOf(risk, 'LIVE_HEAVY')).toBe(10);
    expect(risk).toMatchObject({ score: 40, level: 'MEDIUM' });
  });

  it('prober (stakes at the cap) -> LIMIT_PROBING and HIGH_REJECT_RATIO; MEDIUM halves its cap', async () => {
    const playerId = await richPlayer(db.pool, 'prober');
    const bets = cycle<ProfileBet>(10, (i) => ({
      stake: i % 2 === 0 ? '499.99' : '500.01',
      odds: ['1.50'],
      gapMs: 20 * SECOND,
    }));
    const responses = await playBets(harness, playerId, bets);
    expect(responses.filter((r) => r.decision === 'REJECTED')).toHaveLength(5);
    const risk = await storedRisk(db.pool, playerId);
    expect(pointsOf(risk, 'LIMIT_PROBING')).toBe(20);
    expect(pointsOf(risk, 'HIGH_REJECT_RATIO')).toBe(10);
    expect(risk.level).toBe('MEDIUM');
    // The multiplier now scales the cap: 499.99 passed at LOW, MEDIUM caps the stake at 250.00.
    const next = await playBet(harness, playerId, { stake: '499.99', odds: ['1.50'] });
    expect(next).toMatchObject({ riskLevel: 'MEDIUM', reasonCodes: ['STAKE_ABOVE_MAX'] });
  });
});

describe('spec 002 CA-4: each signal flags the simulator profile it targets (chaser, high roller)', () => {
  it('chaser (doubles the stake after each loss) -> STAKE_SPIKE, MEDIUM at 10x its usual stake', async () => {
    const playerId = await richPlayer(db.pool, 'chaser');
    const flat = cycle<ProfileBet>(5, () => ({ stake: '5.00', odds: ['2.00'], result: 'LOST' }));
    expectAllAccepted(await playBets(harness, playerId, flat));
    const doubling = ['10.00', '20.00', '40.00', '80.00', '160.00', '320.00'];
    const seen: number[] = [];
    for (const stake of doubling) {
      expect(
        (await playBet(harness, playerId, { stake, odds: ['2.00'], result: 'LOST' })).decision,
      ).toBe('ACCEPTED');
      seen.push(pointsOf(await storedRisk(db.pool, playerId), 'STAKE_SPIKE'));
    }
    expect(seen).toEqual([0, 0, 20, 20, 20, 35]);
    expect((await storedRisk(db.pool, playerId)).level).toBe('MEDIUM');
  });

  it('high roller (big accumulators) -> LONGSHOT_ACCA, and payout-cap rejections -> LIMIT_PROBING', async () => {
    const playerId = await richPlayer(db.pool, 'roller');
    // 100.00 at 4.00^3 = 64.00 pays 6,400.00; 250.00 at 6.00^3 = 216.00 would pay 54,000.00 > 50,000.00.
    // Open exposure stays below the 100,000.00 cap, so the only rejection reason is the payout cap.
    const bets = cycle<ProfileBet>(10, (i) =>
      i % 3 === 2
        ? { stake: '250.00', odds: ['6.00', '6.00', '6.00'], gapMs: 30 * SECOND }
        : { stake: '100.00', odds: ['4.00', '4.00', '4.00'], gapMs: 30 * SECOND },
    );
    const responses = await playBets(harness, playerId, bets);
    expect(responses.flatMap((r) => r.reasonCodes)).toEqual([
      'PAYOUT_ABOVE_MAX',
      'PAYOUT_ABOVE_MAX',
      'PAYOUT_ABOVE_MAX',
    ]);
    const risk = await storedRisk(db.pool, playerId);
    expect(pointsOf(risk, 'LONGSHOT_ACCA')).toBe(10);
    expect(pointsOf(risk, 'LIMIT_PROBING')).toBe(20);
    expect(risk.level).toBe('MEDIUM');
  });

  it('the next decision stores the score and signals that produced its level', async () => {
    const playerId = await richPlayer(db.pool, 'explained');
    const burst = cycle<ProfileBet>(20, () => ({
      stake: '1.00',
      odds: ['1.90'],
      isLive: true,
      gapMs: 300,
    }));
    await playBets(harness, playerId, burst);
    const response = await playBet(harness, playerId, {
      stake: '1.00',
      odds: ['1.90'],
      gapMs: 300,
    });
    const { rows } = await db.pool.query<{
      score: number;
      risk_level: string;
      signals: SignalValue[];
    }>(
      `SELECT score, risk_level, explanation -> 'signals' AS signals FROM decisions WHERE reserve_id = $1`,
      [response.reserveId],
    );
    expect(rows[0]).toMatchObject({ score: 40, risk_level: 'MEDIUM' });
    expect(rows[0]?.signals.find((s) => s.code === 'BURST_CADENCE')?.points).toBe(30);
  });
});
