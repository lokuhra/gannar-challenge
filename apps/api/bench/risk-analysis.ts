// T117: the numbers behind docs/risk-justification.md. SIMULATED DATA ONLY.
// Run: scripts\pnpm.cmd --filter api exec tsx --conditions=source bench/risk-analysis.ts
//
// No database and no network. The risk code is the real one (counters, signals, score, level,
// effective limits); the hard limits that wallet_reserve checks in SQL are restated here in bigint.
// The restatement is checked first against the table measured through the real database
// (docs/risk-signal-hits.md, seed 7): the script stops if the two differ.
import {
  DEMO_PROFILES,
  formatMoney,
  parseMoney,
  parseOdds,
  RuleSetSchema,
  SIGNAL_CODES,
  type DemoProfile,
  type ReasonCode,
  type RiskLevel,
  type RuleSet,
  type SignalCode,
} from 'contracts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { effectiveLimits, levelForScore, nextLevel, type LevelState } from '../src/risk/levels';
import {
  EMPTY_COUNTERS,
  recordReserve,
  recordSettlement,
  type RiskCounters,
} from '../src/risk/risk-counters';
import { evaluateSignals, scoreOf } from '../src/risk/signals';

interface PlannedBet {
  readonly reserveId: string;
  readonly playerId: string;
  readonly profile: DemoProfile;
  readonly stake: string;
  readonly potentialPayout: string;
  readonly selections: ReadonlyArray<{ eventId: string; odds: string; isLive: boolean }>;
  readonly placeAtMs: number;
  readonly settleAtMs: number;
  readonly result: 'WON' | 'LOST';
}
interface Plan {
  readonly players: ReadonlyArray<{ playerId: string; profile: DemoProfile }>;
  readonly bets: readonly PlannedBet[];
}

/** The simulator is loaded by path (it is not an api dependency); set by `main`. */
let buildPlan: (config: unknown) => Plan;
let withDefaults: (config: Record<string, unknown>) => unknown;

async function loadSimulator(): Promise<void> {
  const simulator = resolve(__dirname, '../../simulator/src');
  const plan = (await import(resolve(simulator, 'plan.ts'))) as { buildPlan: typeof buildPlan };
  const config = (await import(resolve(simulator, 'config.ts'))) as {
    withDefaults: typeof withDefaults;
  };
  buildPlan = plan.buildPlan;
  withDefaults = config.withDefaults;
}

const migration = readFileSync(
  resolve(__dirname, '../db/migrations/1766016000100_rule-set-v1.sql'),
  'utf8',
);
const DEFAULTS: RuleSet = RuleSetSchema.parse(JSON.parse(migration.split('$json$')[1] ?? ''));

const T0 = Date.parse('2026-12-18T12:00:00.000Z');
const PLAYERS_PER_PROFILE = 6;
const RANK: Record<RiskLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, BLOCKED: 3 };

interface PlayerState {
  readonly profile: DemoProfile;
  counters: RiskCounters;
  level: LevelState;
  top: RiskLevel;
  readonly hits: Set<SignalCode>;
  decisionTimesMs: number[];
  exposure: bigint;
  /** Accepted stakes minus payouts so far, and its highest value (spec 002 daily net loss). */
  netLoss: bigint;
  peakNetLoss: bigint;
  bets: number;
  /** Refused although the same bet passes the hard limits at LOW: the cost of the level. */
  refusedByLevel: number;
  refused: number;
}

interface Open {
  readonly net: bigint;
  readonly events: readonly string[];
}

/** A value the data must hold; a missing one stops the script. */
function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`missing ${name}`);
  return value;
}

/** The open bets and the event liability of one run, shared by all its players. */
interface Book {
  readonly rules: RuleSet;
  readonly open: Map<string, Open>;
  readonly liability: Map<string, bigint>;
}

function hardLimitReasons(
  book: Book,
  level: RiskLevel,
  bet: PlannedBet,
  state: PlayerState,
): ReasonCode[] {
  if (level === 'BLOCKED') return ['PLAYER_BLOCKED'];
  const isLive = bet.selections.some((selection) => selection.isLive);
  const limits = effectiveLimits(book.rules, level, isLive);
  const cap = (code: ReasonCode): bigint => parseMoney(limits[code] ?? '0.00');
  const stake = parseMoney(bet.stake);
  const payout = parseMoney(bet.potentialPayout);
  const net = payout - stake;
  const reasons: ReasonCode[] = [];
  if (stake < cap('STAKE_BELOW_MIN')) reasons.push('STAKE_BELOW_MIN');
  if (stake > cap('STAKE_ABOVE_MAX')) reasons.push('STAKE_ABOVE_MAX');
  if (payout > cap('PAYOUT_ABOVE_MAX')) reasons.push('PAYOUT_ABOVE_MAX');
  if (state.exposure + net > cap('PLAYER_EXPOSURE_LIMIT')) reasons.push('PLAYER_EXPOSURE_LIMIT');
  const recent = state.decisionTimesMs.filter((at) => at > T0 + bet.placeAtMs - 10_000).length;
  if (recent + 1 > Number(limits.VELOCITY_LIMIT)) reasons.push('VELOCITY_LIMIT');
  if (reasons.length > 0) return reasons;
  const eventCap = cap('EVENT_LIABILITY_LIMIT');
  const isFull = bet.selections.some((s) => (book.liability.get(s.eventId) ?? 0n) + net > eventCap);
  return isFull ? ['EVENT_LIABILITY_LIMIT'] : [];
}

function rescore(state: PlayerState, rules: RuleSet, nowMs: number): void {
  const signals = evaluateSignals(state.counters, rules, nowMs);
  for (const signal of signals) if (signal.points > 0) state.hits.add(signal.code);
  const transition = nextLevel(
    state.level,
    levelForScore(scoreOf(signals), rules),
    new Date(nowMs),
    rules.deEscalationCooldownSeconds,
  );
  state.level = transition.state;
  if (RANK[state.level.level] > RANK[state.top]) state.top = state.level.level;
}

function newPlayer(profile: DemoProfile): PlayerState {
  return {
    profile,
    counters: EMPTY_COUNTERS,
    level: { level: 'LOW', belowThresholdSince: null },
    top: 'LOW',
    hits: new Set(),
    decisionTimesMs: [],
    exposure: 0n,
    netLoss: 0n,
    peakNetLoss: 0n,
    bets: 0,
    refusedByLevel: 0,
    refused: 0,
  };
}

/** Opens (or, with a negative amount, closes) an amount on every event of a bet. */
function addLiability(book: Book, events: readonly string[], amount: bigint): void {
  for (const id of events) book.liability.set(id, (book.liability.get(id) ?? 0n) + amount);
}

function place(book: Book, state: PlayerState, bet: PlannedBet, nowMs: number): void {
  const level = state.level.level;
  const reasons = hardLimitReasons(book, level, bet, state);
  state.bets += 1;
  state.decisionTimesMs = [...state.decisionTimesMs.slice(-30), nowMs];
  const stake = parseMoney(bet.stake);
  if (reasons.length > 0) {
    state.refused += 1;
    if (level !== 'LOW' && hardLimitReasons(book, 'LOW', bet, state).length === 0) {
      state.refusedByLevel += 1;
    }
  } else {
    const net = parseMoney(bet.potentialPayout) - stake;
    const events = bet.selections.map((s) => s.eventId);
    book.open.set(bet.reserveId, { net, events });
    state.exposure += net;
    addLiability(book, events, net);
    state.netLoss += stake;
    if (state.netLoss > state.peakNetLoss) state.peakNetLoss = state.netLoss;
  }
  state.counters = recordReserve(
    state.counters,
    {
      stakeMinor: stake,
      oddsScaled: bet.selections.map((s) => parseOdds(s.odds)),
      isLive: bet.selections.some((s) => s.isLive),
      reasonCodes: reasons,
      atMs: nowMs,
    },
    book.rules,
  );
}

/** False when the bet was refused, so there is nothing to settle. */
function settle(book: Book, state: PlayerState, bet: PlannedBet): boolean {
  const held = book.open.get(bet.reserveId);
  if (!held) return false;
  book.open.delete(bet.reserveId);
  state.exposure -= held.net;
  addLiability(book, held.events, -held.net);
  if (bet.result === 'WON') state.netLoss -= parseMoney(bet.potentialPayout);
  state.counters = recordSettlement(state.counters, {
    stakeMinor: parseMoney(bet.stake),
    payoutMinor: bet.result === 'WON' ? parseMoney(bet.potentialPayout) : 0n,
    result: bet.result,
  });
  return true;
}

/** Plays one plan in time order, as apps/api/test/risk/profile-hit-table.test.ts does. */
function play(plan: Plan, rules: RuleSet): PlayerState[] {
  const players = new Map<string, PlayerState>(
    plan.players.map((player) => [player.playerId, newPlayer(player.profile)]),
  );
  const steps = plan.bets.flatMap((bet) => [
    { atMs: bet.placeAtMs, kind: 'place' as const, bet },
    { atMs: bet.settleAtMs, kind: 'settle' as const, bet },
  ]);
  steps.sort((a, b) => a.atMs - b.atMs || (a.kind === 'place' ? -1 : 1));
  const book: Book = { rules, open: new Map(), liability: new Map() };
  let nowMs = T0;
  for (const { atMs, kind, bet } of steps) {
    nowMs = Math.max(nowMs, T0 + atMs);
    const state = players.get(bet.playerId);
    if (!state) continue;
    if (kind === 'place') place(book, state, bet, nowMs);
    else if (!settle(book, state, bet)) continue;
    rescore(state, rules, nowMs);
  }
  return [...players.values()];
}

/** With fewer profiles the rate drops in proportion, so each player bets as often. */
function planOf(
  seed: number,
  minutes: number,
  profiles: readonly DemoProfile[] = DEMO_PROFILES,
): Plan {
  return buildPlan(
    withDefaults({
      seed,
      players: PLAYERS_PER_PROFILE * profiles.length,
      ratePerSecond: (2 * profiles.length) / DEMO_PROFILES.length,
      durationMs: minutes * 60_000,
      mix: Object.fromEntries(profiles.map((profile) => [profile, 1])),
    }),
  );
}

function withoutVelocity(rules: RuleSet): RuleSet {
  return { ...rules, limits: { ...rules.limits, velocityPer10s: { base: '100000' } } };
}

// ---------- 0. The restatement of the SQL limits matches the database measurement ----------

function crossCheck(): void {
  const players = play(planOf(7, 15), withoutVelocity(DEFAULTS));
  const count = (profile: DemoProfile, test: (p: PlayerState) => boolean): number =>
    players.filter((p) => p.profile === profile && test(p)).length;
  // docs/risk-signal-hits.md, in DEMO_PROFILES order: rejected bets and players at MEDIUM+.
  const measured: Record<DemoProfile, readonly [number, number]> = {
    casual: [0, 1],
    high_roller: [56, 4],
    sharp: [0, 6],
    bot: [0, 6],
    prober: [92, 4],
    chaser: [22, 5],
  };
  for (const profile of DEMO_PROFILES) {
    const refused = players
      .filter((p) => p.profile === profile)
      .reduce((total, p) => total + p.refused, 0);
    const flagged = count(profile, (p) => p.top !== 'LOW');
    const [expectedRefused, expectedFlagged] = measured[profile];
    if (refused !== expectedRefused || flagged !== expectedFlagged) {
      throw new Error(
        `cross-check failed for ${profile}: refused ${String(refused)}/${String(expectedRefused)}, ` +
          `MEDIUM+ ${String(flagged)}/${String(expectedFlagged)}`,
      );
    }
  }
  console.log(
    'Cross-check with the database run (seed 7): rejections and MEDIUM+ players match on all six profiles.',
  );
}

// ---------- 1. Detection and false positives over many seeds ----------

interface Rates {
  readonly players: number;
  readonly medium: number;
  readonly high: number;
  readonly blocked: number;
  readonly bets: number;
  readonly refused: number;
  readonly refusedByLevel: number;
  readonly hits: Map<SignalCode, number>;
}

function measure(
  rules: RuleSet,
  seeds: number,
  minutes: number,
  profiles: readonly DemoProfile[] = DEMO_PROFILES,
): Map<DemoProfile, Rates> {
  const totals = new Map<DemoProfile, PlayerState[]>(DEMO_PROFILES.map((p) => [p, []]));
  for (let seed = 1; seed <= seeds; seed += 1) {
    for (const state of play(planOf(seed, minutes, profiles), rules)) {
      totals.get(state.profile)?.push(state);
    }
  }
  return new Map(
    [...totals].map(([profile, list]) => {
      const sum = (of: (p: PlayerState) => number): number =>
        list.reduce((total, p) => total + of(p), 0);
      return [
        profile,
        {
          players: list.length,
          medium: sum((p) => Number(p.top !== 'LOW')),
          high: sum((p) => Number(RANK[p.top] >= RANK.HIGH)),
          blocked: sum((p) => Number(p.top === 'BLOCKED')),
          bets: sum((p) => p.bets),
          refused: sum((p) => p.refused),
          refusedByLevel: sum((p) => p.refusedByLevel),
          hits: new Map(SIGNAL_CODES.map((c) => [c, sum((p) => Number(p.hits.has(c)))])),
        },
      ];
    }),
  );
}

const ratesOf = (rates: ReadonlyMap<DemoProfile, Rates>, profile: DemoProfile): Rates =>
  required(rates.get(profile), `rates of ${profile}`);

const percent = (part: number, whole: number): string =>
  whole === 0 ? '0.0%' : `${((100 * part) / whole).toFixed(1)}%`;

/** Wilson 95% interval of a proportion (players are the sample). */
function interval(part: number, whole: number): string {
  const z = 1.96;
  const p = part / whole;
  const base = p + (z * z) / (2 * whole);
  const spread = z * Math.sqrt((p * (1 - p)) / whole + (z * z) / (4 * whole * whole));
  const scale = 1 + (z * z) / whole;
  const bound = (value: number): string => (100 * Math.max(0, value / scale)).toFixed(1);
  return `${bound(base - spread)} to ${bound(base + spread)}`;
}

function table(header: string[], rows: string[][]): void {
  console.log(`| ${header.join(' | ')} |`);
  console.log(`|${header.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${row.join(' | ')} |`);
}

function ratesReport(seeds: number, minutes: number): void {
  console.log(
    `\n### Default rules, ${String(seeds)} seeds, ${String(minutes)} simulated minutes, ` +
      `${String(seeds * PLAYERS_PER_PROFILE)} players per profile\n`,
  );
  const rates = measure(DEFAULTS, seeds, minutes);
  table(
    [
      'Profile',
      'Reaches MEDIUM+',
      '95% interval (%)',
      'HIGH+',
      'BLOCKED',
      'Bets refused',
      'Refused because of the level',
    ],
    DEMO_PROFILES.map((profile) => {
      const r = ratesOf(rates, profile);
      return [
        profile,
        percent(r.medium, r.players),
        interval(r.medium, r.players),
        percent(r.high, r.players),
        percent(r.blocked, r.players),
        percent(r.refused, r.bets),
        percent(r.refusedByLevel, r.bets),
      ];
    }),
  );
  console.log('\nPlayers that scored on each signal at least once:\n');
  table(
    ['Profile', ...SIGNAL_CODES],
    DEMO_PROFILES.map((profile) => {
      const r = ratesOf(rates, profile);
      return [profile, ...SIGNAL_CODES.map((c) => percent(r.hits.get(c) ?? 0, r.players))];
    }),
  );
}

// ---------- 2. What breaks if a value is higher or lower ----------

type Change = (rules: RuleSet) => RuleSet;

function signalChange(code: SignalCode, change: Partial<RuleSet['signals'][SignalCode]>): Change {
  return (rules) => ({
    ...rules,
    signals: { ...rules.signals, [code]: { ...rules.signals[code], ...change } },
  });
}

const tiers = (...values: [number, number][]): { threshold: number; points: number }[] =>
  values.map(([threshold, points]) => ({ threshold, points }));

const VARIANTS: ReadonlyArray<readonly [string, Change]> = [
  ['defaults', (rules) => rules],
  [
    'SHARP_PROFIT ratio 0.25 / 0.5',
    signalChange('SHARP_PROFIT', { tiers: tiers([0.25, 25], [0.5, 40]) }),
  ],
  [
    'SHARP_PROFIT ratio 1.0 / 2.0',
    signalChange('SHARP_PROFIT', { tiers: tiers([1, 25], [2, 40]) }),
  ],
  ['SHARP_PROFIT minSample 10', signalChange('SHARP_PROFIT', { minSample: 10 })],
  ['SHARP_PROFIT minSample 30', signalChange('SHARP_PROFIT', { minSample: 30 })],
  ['SHARP_PROFIT minSample 40', signalChange('SHARP_PROFIT', { minSample: 40 })],
  ['STAKE_SPIKE 3x / 6x', signalChange('STAKE_SPIKE', { tiers: tiers([3, 20], [6, 35]) })],
  ['STAKE_SPIKE 8x / 15x', signalChange('STAKE_SPIKE', { tiers: tiers([8, 20], [15, 35]) })],
  [
    'STAKE_SPIKE 20/35 -> 25/35 points',
    signalChange('STAKE_SPIKE', { tiers: tiers([5, 25], [10, 35]) }),
  ],
  ['LIVE_HEAVY share 0.5', signalChange('LIVE_HEAVY', { tiers: tiers([0.5, 10]) })],
  ['LIVE_HEAVY share 0.95', signalChange('LIVE_HEAVY', { tiers: tiers([0.95, 10]) })],
  ['BURST_CADENCE 5 / 10 bets', signalChange('BURST_CADENCE', { tiers: tiers([5, 15], [10, 30]) })],
  [
    'BURST_CADENCE 15 / 30 bets',
    signalChange('BURST_CADENCE', { tiers: tiers([15, 15], [30, 30]) }),
  ],
  ['LIMIT_PROBING 2 rejections', signalChange('LIMIT_PROBING', { tiers: tiers([2, 20]) })],
  ['LIMIT_PROBING 6 rejections', signalChange('LIMIT_PROBING', { tiers: tiers([6, 20]) })],
  ['LIMIT_PROBING 25 points', signalChange('LIMIT_PROBING', { tiers: tiers([3, 25]) })],
  ['LONGSHOT_ACCA share 0.25', signalChange('LONGSHOT_ACCA', { tiers: tiers([0.25, 10]) })],
  ['LONGSHOT_ACCA share 0.75', signalChange('LONGSHOT_ACCA', { tiers: tiers([0.75, 10]) })],
  ['HIGH_REJECT_RATIO 0.3', signalChange('HIGH_REJECT_RATIO', { tiers: tiers([0.3, 10]) })],
  ['HIGH_REJECT_RATIO 0.7', signalChange('HIGH_REJECT_RATIO', { tiers: tiers([0.7, 10]) })],
  [
    'MEDIUM from score 20',
    (r) => ({ ...r, levelThresholds: { ...r.levelThresholds, MEDIUM: 20 } }),
  ],
  [
    'MEDIUM from score 35',
    (r) => ({ ...r, levelThresholds: { ...r.levelThresholds, MEDIUM: 35 } }),
  ],
  ['HIGH from score 40', (r) => ({ ...r, levelThresholds: { ...r.levelThresholds, HIGH: 40 } })],
  [
    'BLOCKED from score 60',
    (r) => ({ ...r, levelThresholds: { ...r.levelThresholds, BLOCKED: 60 } }),
  ],
];

function sensitivityReport(seeds: number, minutes: number): void {
  console.log(
    `\n### One value changed at a time, ${String(seeds)} seeds, ${String(minutes)} minutes ` +
      '(share of players that reach MEDIUM or more; HIGH or more in brackets)\n',
  );
  table(
    ['Variant', ...DEMO_PROFILES],
    VARIANTS.map(([name, change]) => {
      const rates = measure(change(DEFAULTS), seeds, minutes);
      return [
        name,
        ...DEMO_PROFILES.map((profile) => {
          const r = ratesOf(rates, profile);
          return `${percent(r.medium, r.players)} (${percent(r.high, r.players)})`;
        }),
      ];
    }),
  );
}

// ---------- 3. Worst-case loss under the hard limits ----------

const major = (minor: bigint): string => formatMoney(minor).replace(/\B(?=(\d{3})+(?!\d)\.)/g, ',');

function lossReport(): void {
  const levels: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'BLOCKED'];
  console.log(
    '\n### Hard limits and worst-case loss per level (USD, computed from the default rules)\n',
  );
  const minStake = parseMoney(DEFAULTS.limits.minStake.base);
  const rows = levels.map((level) => {
    const limits = effectiveLimits(DEFAULTS, level);
    const of = (code: string): bigint =>
      level === 'BLOCKED' ? 0n : parseMoney(required(limits[code], code));
    const live =
      level === 'BLOCKED'
        ? 0n
        : parseMoney(
            required(effectiveLimits(DEFAULTS, level, true).STAKE_ABOVE_MAX, 'live max stake'),
          );
    const payout = of('PAYOUT_ABOVE_MAX');
    const exposure = of('PLAYER_EXPOSURE_LIMIT');
    const perBet = payout === 0n ? 0n : payout - minStake;
    const velocity =
      level === 'BLOCKED' ? 0n : BigInt(required(limits.VELOCITY_LIMIT, 'VELOCITY_LIMIT'));
    const betsPerDay = velocity * 8_640n;
    return [
      level,
      major(of('STAKE_ABOVE_MAX')),
      major(live),
      major(payout),
      major(exposure),
      major(of('EVENT_LIABILITY_LIMIT')),
      velocity.toString(),
      major(perBet < exposure ? perBet : exposure),
      major(betsPerDay * perBet),
    ];
  });
  table(
    [
      'Level',
      'Max stake',
      'Max stake live',
      'Max payout',
      'Player open net (also: one player, one event)',
      'Event net liability',
      'Bets per 10 s',
      'Worst loss on one bet',
      'Arithmetic ceiling per player per day',
    ],
    rows,
  );
  lossBounds();
}

function lossBounds(): void {
  // A winner under detection: SHARP_PROFIT needs `minSample` settled bets before it can fire.
  const before = BigInt((DEFAULTS.signals.SHARP_PROFIT.minSample ?? 1) - 1);
  const bet = parseMoney(DEFAULTS.limits.maxPayout.base);
  const longOdds = parseOdds(DEFAULTS.limits.maxOdds.base);
  const stake = (bet * 100n) / longOdds;
  console.log(
    `\nBefore SHARP_PROFIT can fire (${before.toString()} settled bets), a player who wins every one at the ` +
      `payout cap with a ${major(stake)} stake takes up to ${major(before * (bet - stake))} from the house.`,
  );
  for (const events of [10n, 480n]) {
    console.log(
      `Events bound: ${events.toString()} settled events in a day cannot cost the house more than ` +
        `${major(events * parseMoney(DEFAULTS.limits.eventLiability.base))}.`,
    );
  }
}

// ---------- 4. What each hard limit costs a legitimate simulated player ----------

function costReport(seeds: number): void {
  console.log(
    `\n### Share of simulated bets above a candidate cap (${String(seeds)} seeds, 15 minutes)\n`,
  );
  const bets: PlannedBet[] = [];
  for (let seed = 1; seed <= seeds; seed += 1) bets.push(...planOf(seed, 15).bets);
  const share = (profile: DemoProfile, over: (bet: PlannedBet) => boolean): string => {
    const own = bets.filter((bet) => bet.profile === profile);
    return percent(own.filter(over).length, own.length);
  };
  const legit: DemoProfile[] = ['casual', 'high_roller'];
  const stakeOver =
    (cap: string) =>
    (bet: PlannedBet): boolean =>
      parseMoney(bet.stake) > parseMoney(cap);
  const payoutOver =
    (cap: string) =>
    (bet: PlannedBet): boolean =>
      parseMoney(bet.potentialPayout) > parseMoney(cap);
  table(
    ['Cap', ...legit],
    [
      ...['100.00', '250.00', '500.00', '1000.00'].map((cap) => [
        `stake above ${cap}`,
        ...legit.map((p) => share(p, stakeOver(cap))),
      ]),
      ...['10000.00', '25000.00', '50000.00', '100000.00'].map((cap) => [
        `payout above ${cap}`,
        ...legit.map((p) => share(p, payoutOver(cap))),
      ]),
    ],
  );
}

// ---------- 5. The casual false positive: longer sessions, SHARP_PROFIT variants ----------

function casualReport(seeds: number): void {
  console.log(
    `\n### SHARP_PROFIT variants over longer sessions (${String(seeds)} seeds, casual and sharp ` +
      'players only; share that reaches MEDIUM or more: casual / sharp)\n',
  );
  const durations = [15, 60, 180];
  const variants: ReadonlyArray<readonly [string, Change]> = [
    ['defaults (ratio 0.5 / 1.0, minSample 20)', (rules) => rules],
    ['minSample 30', signalChange('SHARP_PROFIT', { minSample: 30 })],
    ['minSample 40', signalChange('SHARP_PROFIT', { minSample: 40 })],
    ['minSample 50 (the whole window)', signalChange('SHARP_PROFIT', { minSample: 50 })],
    ['ratio 0.75 / 1.5', signalChange('SHARP_PROFIT', { tiers: tiers([0.75, 25], [1.5, 40]) })],
    ['ratio 1.0 / 2.0', signalChange('SHARP_PROFIT', { tiers: tiers([1, 25], [2, 40]) })],
  ];
  const mix: DemoProfile[] = ['casual', 'sharp'];
  table(
    ['Variant', ...durations.map((minutes) => `${String(minutes)} min`)],
    variants.map(([name, change]) => [
      name,
      ...durations.map((minutes) => {
        const rates = measure(change(DEFAULTS), seeds, minutes, mix);
        return mix
          .map((profile) => {
            const r = ratesOf(rates, profile);
            return percent(r.medium, r.players);
          })
          .join(' / ');
      }),
    ]),
  );
}

// ---------- 6. How much one player is down: the daily net loss limit ----------

function dailyLossReport(seeds: number, durations: readonly number[]): void {
  console.log(
    `\n### Highest net loss of a player in one session (USD, ${String(seeds)} seeds, default ` +
      'rules, unlimited funds): median / 99th percentile / maximum\n',
  );
  const sessions = durations.map((minutes) => {
    const players: PlayerState[] = [];
    for (let seed = 1; seed <= seeds; seed += 1) {
      players.push(...play(planOf(seed, minutes), DEFAULTS));
    }
    return players;
  });
  table(
    ['Profile', ...durations.map((minutes) => `${String(minutes)} min`)],
    DEMO_PROFILES.map((profile) => [
      profile,
      ...sessions.map((players) => {
        const peaks = players
          .filter((p) => p.profile === profile)
          .map((p) => p.peakNetLoss)
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        const at = (share: number): string =>
          major(required(peaks[Math.ceil(share * peaks.length) - 1], 'peak'));
        return `${at(0.5)} / ${at(0.99)} / ${at(1)}`;
      }),
    ]),
  );
}

async function main(): Promise<void> {
  await loadSimulator();
  console.log('SIMULATED DATA: seeded traffic of apps/simulator, not real betting data.');
  crossCheck();
  if (process.argv.includes('--daily-loss')) {
    dailyLossReport(50, [15, 60, 180]);
    return;
  }
  lossReport();
  ratesReport(200, 15);
  ratesReport(50, 60);
  sensitivityReport(100, 15);
  costReport(50);
  casualReport(30);
}

void main();
