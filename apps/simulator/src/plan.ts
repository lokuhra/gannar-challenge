import {
  DEMO_PROFILES,
  expectedPayout,
  formatMoney,
  MARKET_DEFS,
  formatOdds,
  parseMoney,
  parseOdds,
  type DemoProfile,
  type SettleResult,
} from 'contracts';
import type { SimulationConfig } from './config';
import { createRng, type Rng } from './rng';

export type WalletOp = 'reserve' | 'debit' | 'settle';
export type ResendKind = 'duplicate' | 'after_delay' | 'after_response';

export interface PlannedPlayer {
  playerId: string;
  displayName: string;
  profile: DemoProfile;
  openingBalance: string;
  currency: string;
}

export interface PlannedSelection {
  eventId: string;
  market: string;
  selectionId: string;
  odds: string;
  isLive: boolean;
}

export interface PlannedBet {
  reserveId: string;
  playerId: string;
  profile: DemoProfile;
  currency: string;
  stake: string;
  potentialPayout: string;
  selections: PlannedSelection[];
  /** Offsets from the start of the run. */
  placeAtMs: number;
  settleAtMs: number;
  result: SettleResult;
  payout: string;
  settleBeforeDebit: boolean;
  resends: Record<WalletOp, ResendKind[]>;
}

export interface Plan {
  players: PlannedPlayer[];
  bets: PlannedBet[];
}

interface ProfileSpec {
  /** Win probability = edge / combined odds (capped): 1 is a fair price, below 1 the bookmaker margin. */
  edge: number;
  maxSelections: number;
  liveRate: number;
}

const PROFILES: Record<DemoProfile, ProfileSpec> = {
  casual: { edge: 0.9, maxSelections: 2, liveRate: 0.2 },
  high_roller: { edge: 0.9, maxSelections: 3, liveRate: 0.3 },
  sharp: { edge: 2, maxSelections: 1, liveRate: 0.2 },
  bot: { edge: 0.9, maxSelections: 1, liveRate: 0.9 },
  prober: { edge: 0.9, maxSelections: 2, liveRate: 0.3 },
  chaser: { edge: 0.9, maxSelections: 2, liveRate: 0.3 },
};

/** Every market of the T47 catalogue, so the simulated traffic spreads over all of them. */
const MARKETS = MARKET_DEFS.map((def) => ({ market: def.id, selections: def.selections }));

const EVENT_COUNT = 40;
const MAX_BURST = 8;
const MAX_WIN_PROBABILITY = 0.95;
/** Share of the high roller's bets that are a three-leg tail accumulator (every leg 3.50 to 6.00). */
const TAIL_ACCA_RATE = 0.5;

function assignProfiles(config: SimulationConfig): DemoProfile[] {
  const weights = DEMO_PROFILES.map((profile) => ({
    profile,
    weight: config.mix[profile] ?? 0,
  })).filter((entry) => entry.weight > 0);
  if (weights.length === 0) throw new RangeError('the profile mix has no positive weight');
  const assigned = new Map<DemoProfile, number>();
  const profiles: DemoProfile[] = [];
  for (let index = 0; index < config.players; index += 1) {
    // Weighted round robin: the profile that is furthest below its share goes next.
    let best = weights[0];
    for (const entry of weights) {
      const ratio = (assigned.get(entry.profile) ?? 0) / entry.weight;
      const bestRatio = best ? (assigned.get(best.profile) ?? 0) / best.weight : Infinity;
      if (ratio < bestRatio) best = entry;
    }
    if (!best) throw new RangeError('no profile available');
    assigned.set(best.profile, (assigned.get(best.profile) ?? 0) + 1);
    profiles.push(best.profile);
  }
  return profiles;
}

function buildPlayers(config: SimulationConfig): PlannedPlayer[] {
  return assignProfiles(config).map((profile, index) => {
    const number = String(index + 1).padStart(4, '0');
    return {
      playerId: `sim${String(config.seed)}-p${number}`,
      displayName: `Sim ${profile} ${number}`,
      profile,
      openingBalance: config.openingBalance,
      currency: config.currency,
    };
  });
}

function pickSelections(rng: Rng, profile: DemoProfile): PlannedSelection[] {
  const tailAcca = profile === 'high_roller' && rng.chance(TAIL_ACCA_RATE);
  const count = tailAcca ? 3 : rng.int(1, PROFILES[profile].maxSelections);
  const events = new Set<number>();
  while (events.size < count) events.add(rng.int(1, EVENT_COUNT));
  return [...events].map((event) => {
    const market = rng.pick(MARKETS);
    const longshot = (profile === 'casual' || profile === 'prober') && rng.chance(0.15);
    return {
      eventId: `SIM-E${String(event).padStart(3, '0')}`,
      market: market.market,
      selectionId: rng.pick(market.selections),
      odds: formatOdds(BigInt(longshot ? rng.int(800, 3000) : rng.int(tailAcca ? 350 : 130, 600))),
      isLive: rng.chance(PROFILES[profile].liveRate),
    };
  });
}

function baseStakeMinor(rng: Rng, profile: DemoProfile, capMinor: number): number {
  switch (profile) {
    case 'casual':
      return rng.int(200, 2000);
    case 'high_roller':
      return rng.int(10_000, 40_000);
    case 'sharp':
      return rng.int(2000, 10_000);
    case 'bot':
      return rng.int(100, 500);
    case 'prober':
      return rng.chance(0.7) ? capMinor - 1 : capMinor - rng.int(2, 4000);
    case 'chaser':
      return rng.int(300, 800);
  }
}

class StakeBook {
  private readonly last = new Map<string, { stake: number; lost: boolean }>();

  constructor(
    private readonly rng: Rng,
    private readonly capMinor: number,
  ) {}

  next(playerId: string, profile: DemoProfile): number {
    const base = baseStakeMinor(this.rng, profile, this.capMinor);
    const previous = this.last.get(playerId);
    if (profile !== 'chaser' || !previous?.lost) return Math.min(base, this.capMinor - 1);
    return Math.min(previous.stake * 2, this.capMinor - 1);
  }

  remember(playerId: string, stake: number, lost: boolean): void {
    this.last.set(playerId, { stake, lost });
  }
}

interface Slot {
  playerId: string;
  profile: DemoProfile;
  at: number;
}

function buildSlots(config: SimulationConfig, players: PlannedPlayer[], rng: Rng): Slot[] {
  const total =
    config.mode === 'match-end'
      ? config.matchEnd.results
      : Math.round((config.ratePerSecond * config.durationMs) / 1000);
  const spacing = config.durationMs / Math.max(total, 1);
  const byProfile = Map.groupBy(players, (player) => player.profile);
  const profiles = [...byProfile.keys()];
  const weightOf = (profile: DemoProfile): number => config.mix[profile] ?? 0;
  const totalWeight = profiles.reduce((sum, profile) => sum + weightOf(profile), 0);
  const slots: Slot[] = [];
  while (slots.length < total) {
    const at = Math.floor(slots.length * spacing);
    let roll = rng.next() * totalWeight;
    const profile = profiles.find((candidate) => (roll -= weightOf(candidate)) < 0) ?? profiles[0];
    const owner = rng.pick(byProfile.get(profile as DemoProfile) ?? players);
    const burst =
      owner.profile === 'bot' ? Math.min(rng.int(4, MAX_BURST), total - slots.length) : 1;
    let offset = 0;
    for (let index = 0; index < burst; index += 1) {
      slots.push({ playerId: owner.playerId, profile: owner.profile, at: at + offset });
      offset += rng.int(5, 40);
    }
  }
  return slots.sort((a, b) => a.at - b.at);
}

function planResends(config: SimulationConfig, rng: Rng): Record<WalletOp, ResendKind[]> {
  const resends: Record<WalletOp, ResendKind[]> = { reserve: [], debit: [], settle: [] };
  for (const op of ['reserve', 'debit', 'settle'] as const) {
    if (rng.chance(config.chaos.duplicateRate)) resends[op].push('duplicate');
    if (rng.chance(config.chaos.resendAfterDelayRate)) resends[op].push('after_delay');
    if (rng.chance(config.chaos.resendAfterResponseRate)) resends[op].push('after_response');
  }
  return resends;
}

export function buildPlan(config: SimulationConfig): Plan {
  const rng = createRng(config.seed);
  const players = buildPlayers(config);
  const capMinor = Number(parseMoney(config.stakeCap));
  const book = new StakeBook(rng, capMinor);
  const slots = buildSlots(config, players, rng);
  const matchEndStart = config.durationMs + 1000;
  const bets = slots.map((slot, index): PlannedBet => {
    const stakeMinor = book.next(slot.playerId, slot.profile);
    const selections = pickSelections(rng, slot.profile);
    const combinedOdds = selections.reduce((total, s) => total * Number(s.odds), 1);
    const won = rng.chance(
      Math.min(MAX_WIN_PROBABILITY, PROFILES[slot.profile].edge / combinedOdds),
    );
    book.remember(slot.playerId, stakeMinor, !won);
    const potential = formatMoney(
      expectedPayout(
        BigInt(stakeMinor),
        selections.map((s) => parseOdds(s.odds)),
      ),
    );
    const settleAtMs =
      config.mode === 'match-end'
        ? matchEndStart + Math.floor((index * config.matchEnd.windowMs) / slots.length)
        : slot.at + rng.int(500, 3000);
    return {
      reserveId: `S${String(config.seed)}-${String(index + 1).padStart(6, '0')}`,
      playerId: slot.playerId,
      profile: slot.profile,
      currency: config.currency,
      stake: formatMoney(BigInt(stakeMinor)),
      potentialPayout: potential,
      selections,
      placeAtMs: slot.at,
      settleAtMs,
      result: won ? 'WON' : 'LOST',
      payout: won ? potential : '0.00',
      settleBeforeDebit: rng.chance(config.chaos.settleBeforeDebitRate),
      resends: planResends(config, rng),
    };
  });
  return { players, bets };
}
