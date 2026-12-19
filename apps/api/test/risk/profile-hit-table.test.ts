import { DEMO_PROFILES, type DemoProfile, type ReserveRequest, type SignalCode } from 'contracts';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { answered, settleRequest } from '../wallet/operations-helpers';
import { payoutFor, reserve } from '../wallet/reserve-helpers';
import { publishProfileRules, riskHarness, storedRisk, type RiskHarness } from './risk-helpers';

// Self-check item 7 (docs/self-check.md): which signals each simulator profile triggers, measured
// by playing the simulator's own seeded plan through the real reserve, settle and risk code (no
// HTTP, a manual clock). The table is printed, saved by scripts/evidence.ts and copied to
// docs/risk-signal-hits.md. The velocity cap is lifted (profile rules, as signals.test.ts) so the
// signals alone judge the traffic; every other hard limit stays on.
const db = useTestDatabase();
let harness: RiskHarness;

/** The part of the simulator plan this test reads (the simulator is not an api dependency). */
interface PlannedBet {
  readonly reserveId: string;
  readonly playerId: string;
  readonly profile: DemoProfile;
  readonly currency: string;
  readonly stake: string;
  readonly selections: ReadonlyArray<{
    readonly eventId: string;
    readonly market: string;
    readonly selectionId: string;
    readonly odds: string;
    readonly isLive: boolean;
  }>;
  readonly placeAtMs: number;
  readonly settleAtMs: number;
  readonly result: 'WON' | 'LOST';
}
interface SimulatorModules {
  readonly buildPlan: (config: unknown) => {
    players: ReadonlyArray<{ playerId: string; profile: DemoProfile }>;
    bets: PlannedBet[];
  };
  readonly withDefaults: (config: Record<string, unknown>) => unknown;
}

/** Loaded by path so api's typecheck does not compile the simulator's sources. */
async function loadSimulator(): Promise<SimulatorModules> {
  const at = (file: string): string => resolve(__dirname, '../../../simulator/src', file);
  const plan = (await import(/* @vite-ignore */ at('plan.ts'))) as Pick<
    SimulatorModules,
    'buildPlan'
  >;
  const config = (await import(/* @vite-ignore */ at('config.ts'))) as Pick<
    SimulatorModules,
    'withDefaults'
  >;
  return { buildPlan: plan.buildPlan, withDefaults: config.withDefaults };
}

const SIGNALS: readonly SignalCode[] = [
  'STAKE_SPIKE',
  'SHARP_PROFIT',
  'LIVE_HEAVY',
  'BURST_CADENCE',
  'LIMIT_PROBING',
  'LONGSHOT_ACCA',
  'HIGH_REJECT_RATIO',
];
const PLAYERS_PER_PROFILE = 6;
const T0 = Date.parse('2026-12-18T12:00:00.000Z');

interface ProfileStats {
  players: Set<string>;
  bets: number;
  rejected: number;
  rejectionReasons: Map<string, number>;
  /** Players that scored > 0 on the signal at any decision. */
  signalPlayers: Map<SignalCode, Set<string>>;
  /** Players whose effective level reached the level at any decision. */
  levelPlayers: Map<string, Set<string>>;
}

const stats = new Map<DemoProfile, ProfileStats>();

function statsOf(profile: DemoProfile): ProfileStats {
  let found = stats.get(profile);
  if (!found) {
    found = {
      players: new Set(),
      bets: 0,
      rejected: 0,
      rejectionReasons: new Map(),
      signalPlayers: new Map(SIGNALS.map((code) => [code, new Set<string>()])),
      levelPlayers: new Map(
        ['LOW', 'MEDIUM', 'HIGH', 'BLOCKED'].map((l) => [l, new Set<string>()]),
      ),
    };
    stats.set(profile, found);
  }
  return found;
}

function requestOf(bet: PlannedBet): ReserveRequest {
  const selections = bet.selections.map((item) => ({
    eventId: item.eventId,
    market: item.market,
    selectionId: item.selectionId,
    odds: item.odds,
    isLive: item.isLive,
  }));
  return {
    reserveId: bet.reserveId,
    playerId: bet.playerId,
    currency: bet.currency,
    stake: bet.stake,
    potentialPayout: payoutFor(bet.stake, selections),
    selections,
  };
}

interface Step {
  readonly atMs: number;
  readonly kind: 'place' | 'settle';
  readonly bet: PlannedBet;
}

const accepted = new Map<string, ReserveRequest>();

async function place(bet: PlannedBet, profileStats: ProfileStats): Promise<void> {
  const request = requestOf(bet);
  const response = await reserve(harness.reserves, request);
  profileStats.bets += 1;
  if (response.decision === 'ACCEPTED') {
    accepted.set(request.reserveId, request);
    return;
  }
  profileStats.rejected += 1;
  for (const code of response.reasonCodes) {
    const seen = profileStats.rejectionReasons.get(code) ?? 0;
    profileStats.rejectionReasons.set(code, seen + 1);
  }
}

async function settle(bet: PlannedBet): Promise<void> {
  const request = accepted.get(bet.reserveId);
  if (!request) return;
  const payout = bet.result === 'WON' ? request.potentialPayout : '0.00';
  answered(await harness.operations.settle(settleRequest(request, bet.result, payout)));
}

async function observe(bet: PlannedBet, profileStats: ProfileStats): Promise<void> {
  const risk = await storedRisk(db.pool, bet.playerId);
  profileStats.levelPlayers.get(risk.effectiveLevel)?.add(bet.playerId);
  for (const code of SIGNALS) {
    if (risk.signals.some((value) => value.code === code && value.points > 0)) {
      profileStats.signalPlayers.get(code)?.add(bet.playerId);
    }
  }
}

beforeAll(async () => {
  await publishProfileRules(db.pool);
  harness = riskHarness(db.pool);
  const { buildPlan, withDefaults } = await loadSimulator();
  const plan = buildPlan(
    withDefaults({
      seed: 7,
      players: PLAYERS_PER_PROFILE * DEMO_PROFILES.length,
      ratePerSecond: 2,
      durationMs: 900_000,
      mix: Object.fromEntries(DEMO_PROFILES.map((profile) => [profile, 1])),
    }),
  );
  for (const player of plan.players) {
    await createPlayer(db.pool, player.playerId, 100_000_000n);
    statsOf(player.profile).players.add(player.playerId);
  }
  const steps: Step[] = plan.bets.flatMap((bet) => [
    { atMs: bet.placeAtMs, kind: 'place' as const, bet },
    { atMs: bet.settleAtMs, kind: 'settle' as const, bet },
  ]);
  steps.sort((a, b) => a.atMs - b.atMs || (a.kind === 'place' ? -1 : 1));
  for (const { atMs, kind, bet } of steps) {
    harness.clock.advance(Math.max(0, T0 + atMs - harness.clock.now().getTime()));
    const profileStats = statsOf(bet.profile);
    await (kind === 'place' ? place(bet, profileStats) : settle(bet));
    await observe(bet, profileStats);
  }
}, 600_000);

const cell = (set: Set<string> | undefined, total: number): string =>
  `${String(set?.size ?? 0)}/${String(total)}`;

describe('signal hits per simulator profile (seed 7, 6 players per profile, 15 simulated minutes)', () => {
  it('prints the table: players per profile that hit each signal and level', () => {
    const lines = [
      '',
      '| Profile | Bets | Rejected | ' + SIGNALS.join(' | ') + ' | MEDIUM+ | HIGH+ | BLOCKED |',
      '|---|---:|---:|' + SIGNALS.map(() => '---:').join('|') + '|---:|---:|---:|',
    ];
    for (const profile of DEMO_PROFILES) {
      const s = statsOf(profile);
      const total = s.players.size;
      const atLeast = (levels: string[]): string => {
        const union = new Set(levels.flatMap((l) => [...(s.levelPlayers.get(l) ?? [])]));
        return cell(union, total);
      };
      lines.push(
        `| ${profile} | ${String(s.bets)} | ${String(s.rejected)} | ` +
          SIGNALS.map((code) => cell(s.signalPlayers.get(code), total)).join(' | ') +
          ` | ${atLeast(['MEDIUM', 'HIGH', 'BLOCKED'])} | ${atLeast(['HIGH', 'BLOCKED'])} | ${atLeast(['BLOCKED'])} |`,
      );
    }
    lines.push('', 'Rejections by reason:');
    for (const profile of DEMO_PROFILES) {
      const reasons = [...statsOf(profile).rejectionReasons].map(([k, v]) => `${k} ${String(v)}`);
      lines.push(`- ${profile}: ${reasons.join(', ') || 'none'}`);
    }
    console.log(lines.join('\n'));
    expect(stats.size).toBe(DEMO_PROFILES.length);
  });

  it('casual players are never HIGH or BLOCKED and are rarely MEDIUM (false positives)', () => {
    const casual = statsOf('casual');
    expect(casual.levelPlayers.get('HIGH')?.size ?? 0).toBe(0);
    expect(casual.levelPlayers.get('BLOCKED')?.size ?? 0).toBe(0);
    // D153: at most 1 of 6 reaches MEDIUM (was 3 of 6 while the simulator drew results at a fixed
    // win rate, whatever the odds, which made the casual traffic profitable by construction).
    expect(casual.levelPlayers.get('MEDIUM')?.size ?? 0).toBeLessThanOrEqual(1);
  });
});

describe('signal hits per simulator profile: tuning checks (D153)', () => {
  it('LONGSHOT_ACCA fires on the simulator traffic (D153)', () => {
    const hit = DEMO_PROFILES.reduce(
      (total, profile) => total + (statsOf(profile).signalPlayers.get('LONGSHOT_ACCA')?.size ?? 0),
      0,
    );
    expect(hit).toBeGreaterThanOrEqual(1);
  });

  it('the sharp and bot profiles keep reaching MEDIUM or more on every player but one (D153)', () => {
    for (const profile of ['sharp', 'bot'] as const) {
      const s = statsOf(profile);
      const union = new Set(
        ['MEDIUM', 'HIGH', 'BLOCKED'].flatMap((l) => [...(s.levelPlayers.get(l) ?? [])]),
      );
      expect(union.size, profile).toBeGreaterThanOrEqual(PLAYERS_PER_PROFILE - 1);
    }
  });

  it('the bot profile is HIGH on most of its players (D154, spec 002)', () => {
    const high = new Set(
      ['HIGH', 'BLOCKED'].flatMap((l) => [...(statsOf('bot').levelPlayers.get(l) ?? [])]),
    );
    expect(high.size).toBeGreaterThanOrEqual(4);
  });

  it('each targeted profile hits its signal on at least half of its players', () => {
    const half = PLAYERS_PER_PROFILE / 2;
    const targets: ReadonlyArray<readonly [DemoProfile, SignalCode]> = [
      ['sharp', 'SHARP_PROFIT'],
      ['bot', 'BURST_CADENCE'],
      ['bot', 'LIVE_HEAVY'],
      ['prober', 'LIMIT_PROBING'],
    ];
    for (const [profile, code] of targets) {
      expect(
        statsOf(profile).signalPlayers.get(code)?.size ?? 0,
        `${profile} ${code}`,
      ).toBeGreaterThanOrEqual(half);
    }
  });
});
