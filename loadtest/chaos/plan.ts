// What the "provider" sends in the crash test (T15, spec 003 CA-8) and what it expects the wallets
// to hold afterwards. Pure and deterministic (seeded), no dependencies: it runs on the host Node
// (native type stripping) and inside Vitest.

export type SettleResult = 'WON' | 'LOST' | 'VOID';

export interface PlayerPlan {
  readonly playerId: string;
  /** Integer cents. */
  readonly opening: bigint;
}

export interface BetPlan {
  readonly reserveId: string;
  readonly playerId: string;
  readonly eventId: string;
  /** Integer cents. */
  readonly stake: bigint;
  /** Integer hundredths (2.50 -> 250n). */
  readonly odds: bigint;
  /** Integer cents, stake x odds exactly (whole-unit stakes keep it exact, D101). */
  readonly potentialPayout: bigint;
  readonly result: SettleResult;
  /** Settle arrives before the debit (implicit debit, D008); the debit comes late, after it. */
  readonly isEarlySettle: boolean;
}

export interface Plan {
  readonly runId: string;
  readonly players: readonly PlayerPlan[];
  readonly bets: readonly BetPlan[];
}

export interface PlanOptions {
  readonly runId: string;
  readonly playerCount: number;
  readonly betCount: number;
  /** Share of bets whose settle comes before the debit (0.3 in T15). */
  readonly earlyShare: number;
  readonly eventCount: number;
  readonly seed: number;
}

/** One provider call. `key` is the idempotency identity: operation + reserveId (spec 003). */
export interface Call {
  readonly key: string;
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
}

const OPENING_CENTS = 100_00n;

/** mulberry32: small, seedable, good enough to shuffle a test plan. Returns [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Integer cents -> contract Money string ("12.30"). */
export function money(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const value = cents < 0n ? -cents : cents;
  return `${sign}${(value / 100n).toString()}.${(value % 100n).toString().padStart(2, '0')}`;
}

/** Contract Money string -> integer cents (no floats). */
export function cents(amount: string): bigint {
  const negative = amount.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? amount.slice(1) : amount).split('.');
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  return negative ? -value : value;
}

function pickResult(random: () => number, isEarlySettle: boolean): SettleResult {
  const roll = random();
  // VOID only on charged bets: a VOID before the charge makes the late debit a 409 by design.
  if (!isEarlySettle && roll < 0.05) return 'VOID';
  return roll < 0.5 ? 'WON' : 'LOST';
}

/** N players and M bets spread evenly over them; a seeded shuffle decides results and order. */
export function buildPlan(options: PlanOptions): Plan {
  const random = seededRandom(options.seed);
  const players = Array.from({ length: options.playerCount }, (_, index) => ({
    playerId: `CH-${options.runId}-P${index.toString()}`,
    opening: OPENING_CENTS,
  }));
  const earlyCount = Math.round(options.betCount * options.earlyShare);
  const bets = Array.from({ length: options.betCount }, (_, index): BetPlan => {
    const stake = BigInt(1 + Math.floor(random() * 3)) * 100n;
    const odds = 150n + BigInt(Math.floor(random() * 151));
    const isEarlySettle = index < earlyCount;
    return {
      reserveId: `CH-${options.runId}-B${index.toString()}`,
      playerId: players[index % options.playerCount]?.playerId ?? '',
      eventId: `E-CH-${options.runId}-${(index % options.eventCount).toString()}`,
      stake,
      odds,
      potentialPayout: (stake * odds) / 100n,
      result: pickResult(random, isEarlySettle),
      isEarlySettle,
    };
  });
  return { runId: options.runId, players, bets: shuffle(bets, random) };
}

export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const swap = copy[index] as T;
    copy[index] = copy[other] as T;
    copy[other] = swap;
  }
  return copy;
}

export function payoutOf(bet: BetPlan): bigint {
  return bet.result === 'WON' ? bet.potentialPayout : 0n;
}

export function reserveCall(bet: BetPlan): Call {
  return {
    key: `RESERVE:${bet.reserveId}`,
    path: '/v1/wallet/reserve',
    body: {
      reserveId: bet.reserveId,
      playerId: bet.playerId,
      currency: 'USD',
      stake: money(bet.stake),
      potentialPayout: money(bet.potentialPayout),
      selections: [
        { eventId: bet.eventId, market: 'Match winner', odds: money(bet.odds), isLive: false },
      ],
    },
  };
}

export function debitCall(bet: BetPlan): Call {
  return {
    key: `DEBIT:${bet.reserveId}`,
    path: '/v1/wallet/debit',
    body: { reserveId: bet.reserveId, playerId: bet.playerId, amount: money(bet.stake) },
  };
}

export function settleCall(bet: BetPlan): Call {
  return {
    key: `SETTLE:${bet.reserveId}`,
    path: '/v1/wallet/settle',
    body: {
      reserveId: bet.reserveId,
      playerId: bet.playerId,
      result: bet.result,
      payout: money(payoutOf(bet)),
    },
  };
}

/** Provider-side truth: opening - charged stakes + payouts + VOID refunds; nothing held. */
export function expectedTotals(plan: Plan): Map<string, bigint> {
  const totals = new Map(plan.players.map((player) => [player.playerId, player.opening]));
  for (const bet of plan.bets) {
    const delta = bet.result === 'VOID' ? 0n : payoutOf(bet) - bet.stake;
    totals.set(bet.playerId, (totals.get(bet.playerId) ?? 0n) + delta);
  }
  return totals;
}

/** What the wallet side must show for the run once every result is applied exactly once. */
export interface ExpectedLedger {
  readonly settled: number;
  readonly won: number;
  readonly lost: number;
  readonly voided: number;
  /** Integer cents. */
  readonly payouts: bigint;
  readonly stakesCharged: bigint;
}

export function expectedLedger(plan: Plan): ExpectedLedger {
  const count = (result: SettleResult): number =>
    plan.bets.filter((bet) => bet.result === result).length;
  return {
    settled: plan.bets.length,
    won: count('WON'),
    lost: count('LOST'),
    voided: count('VOID'),
    payouts: plan.bets.reduce((sum, bet) => sum + payoutOf(bet), 0n),
    stakesCharged: plan.bets
      .filter((bet) => bet.result !== 'VOID')
      .reduce((sum, bet) => sum + bet.stake, 0n),
  };
}
