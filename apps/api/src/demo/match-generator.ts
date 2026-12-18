import { createHash, createHmac, randomBytes } from 'node:crypto';
import { formatOdds, type DemoMatch, type DemoMatchResults } from 'contracts';

/**
 * Seeded demo matches (T08, D108). Everything derives from the match id: the same id gives the
 * same teams, the same odds and the same final score, so the front and the simulator can ask for
 * the results of a match without the API keeping any state. Only `startsAt` depends on the clock.
 *
 * Odds come from a Poisson goals model (one expected-goals figure per team) with a fixed
 * bookmaker margin, so every market is internally consistent and the final score is drawn from
 * the same model the odds were priced with.
 */

/** Overround: the implied probabilities of a market add up to about 1.06. */
const MARGIN = 1.06;
const MAX_GOALS = 10;
const TOTAL_GOALS_LINE = 2.5;
const MIN_ODDS_SCALED = 101;
const MAX_ODDS_SCALED = 99_999;
const MAX_ID_LENGTH = 64;

const TEAMS = [
  'Atlético Norte',
  'Deportivo Sur',
  'Real Costa',
  'Unión Andina',
  'Club Libertad',
  'Sporting Bahía',
  'Racing Valle',
  'Estudiantes del Plata',
  'Independiente Austral',
  'Municipal Central',
  'Juventud Oriental',
  'Academia Pampa',
] as const;
const COMPETITIONS = ['Liga Demo', 'Copa Demo', 'Torneo Apertura Demo'] as const;

/** Deterministic PRNG (mulberry32) seeded from SHA-256 of `matchId` and a stream name. */
function rngFor(matchId: string, stream: string, secret: string | null = null): () => number {
  // With a secret the stream is an HMAC, so it cannot be recomputed from the public match id.
  const digest =
    secret === null
      ? createHash('sha256').update(`${stream}:${matchId}`, 'utf8').digest()
      : createHmac('sha256', secret).update(`${stream}:${matchId}`, 'utf8').digest();
  let state = digest.readUInt32LE(0);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function poissonPmf(lambda: number): number[] {
  const pmf: number[] = [];
  let term = Math.exp(-lambda);
  for (let goals = 0; goals <= MAX_GOALS; goals += 1) {
    pmf.push(term);
    term = (term * lambda) / (goals + 1);
  }
  return pmf;
}

interface Strengths {
  readonly home: number;
  readonly away: number;
}

function strengthsFor(rng: () => number): Strengths {
  return { home: 0.8 + rng() * 1.4, away: 0.6 + rng() * 1.3 };
}

interface Probabilities {
  readonly home: number;
  readonly draw: number;
  readonly away: number;
  readonly over: number;
  readonly yes: number;
}

function probabilities({ home, away }: Strengths): Probabilities {
  const homePmf = poissonPmf(home);
  const awayPmf = poissonPmf(away);
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over = 0;
  let yes = 0;
  let total = 0;
  for (let h = 0; h <= MAX_GOALS; h += 1) {
    for (let a = 0; a <= MAX_GOALS; a += 1) {
      const p = (homePmf[h] ?? 0) * (awayPmf[a] ?? 0);
      total += p;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
      if (h + a > TOTAL_GOALS_LINE) over += p;
      if (h > 0 && a > 0) yes += p;
    }
  }
  // The truncated tail is below 1e-6; normalise so every market sums to exactly 1.
  return {
    home: homeWin / total,
    draw: draw / total,
    away: awayWin / total,
    over: over / total,
    yes: yes / total,
  };
}

/** Odds with margin as the contract string, clamped to the valid range (1.01..999.99 here). */
function priced(probability: number): string {
  const scaled = Math.round(100 / (probability * MARGIN));
  return formatOdds(BigInt(Math.min(MAX_ODDS_SCALED, Math.max(MIN_ODDS_SCALED, scaled))));
}

interface MarketSpec {
  readonly market: string;
  readonly selections: readonly { readonly label: string; readonly probability: number }[];
}

function marketSpecs(p: Probabilities): MarketSpec[] {
  return [
    {
      market: 'match_winner',
      selections: [
        { label: 'home', probability: p.home },
        { label: 'draw', probability: p.draw },
        { label: 'away', probability: p.away },
      ],
    },
    {
      market: 'double_chance',
      selections: [
        { label: 'home_or_draw', probability: p.home + p.draw },
        { label: 'home_or_away', probability: p.home + p.away },
        { label: 'draw_or_away', probability: p.draw + p.away },
      ],
    },
    {
      market: 'total_goals',
      selections: [
        { label: 'over', probability: p.over },
        { label: 'under', probability: 1 - p.over },
      ],
    },
    {
      market: 'both_teams_to_score',
      selections: [
        { label: 'yes', probability: p.yes },
        { label: 'no', probability: 1 - p.yes },
      ],
    },
  ];
}

/** Unique within a match; the front pairs it with `market`. */
function selectionIdOf(market: string, label: string): string {
  return `${market}.${label}`;
}

interface Seed {
  readonly homeIndex: number;
  readonly awayIndex: number;
  readonly competition: string | undefined;
  readonly isLive: boolean;
  readonly minutes: number;
  readonly strengths: Strengths;
}

/** Every random choice of a match, drawn in a fixed order from one stream. */
function seedOf(matchId: string): Seed {
  const rng = rngFor(matchId, 'match');
  const homeIndex = Math.floor(rng() * TEAMS.length);
  const awayIndex = (homeIndex + 1 + Math.floor(rng() * (TEAMS.length - 1))) % TEAMS.length;
  const competition = COMPETITIONS[Math.floor(rng() * COMPETITIONS.length)];
  const isLive = rng() < 0.4;
  const minutes = 1 + Math.floor(rng() * 89);
  return { homeIndex, awayIndex, competition, isLive, minutes, strengths: strengthsFor(rng) };
}

/** The match of `matchId`. `now` only places `startsAt` (past when live, future otherwise). */
export function generateMatch(matchId: string, now: Date): DemoMatch {
  const seed = seedOf(matchId);
  const offsetMs = seed.minutes * 60_000;
  const startsAt = new Date(now.getTime() + (seed.isLive ? -offsetMs : offsetMs));
  return {
    matchId,
    ...(seed.competition === undefined ? {} : { competition: seed.competition }),
    homeTeam: TEAMS[seed.homeIndex] ?? TEAMS[0],
    awayTeam: TEAMS[seed.awayIndex] ?? TEAMS[1],
    startsAt: startsAt.toISOString(),
    isLive: seed.isLive,
    markets: marketSpecs(probabilities(seed.strengths)).map((spec) => ({
      market: spec.market,
      isLive: seed.isLive,
      selections: spec.selections.map((selection) => ({
        selectionId: selectionIdOf(spec.market, selection.label),
        label: selection.label,
        odds: priced(selection.probability),
      })),
    })),
  };
}

function drawGoals(rng: () => number, lambda: number): number {
  const pmf = poissonPmf(lambda);
  let remaining = rng();
  for (let goals = 0; goals <= MAX_GOALS; goals += 1) {
    remaining -= pmf[goals] ?? 0;
    if (remaining < 0) return goals;
  }
  return MAX_GOALS;
}

/** Final score from the same model the odds were priced with, so favourites win more often. */
function finalScore(matchId: string, secret: string | null): { home: number; away: number } {
  const { strengths } = seedOf(matchId);
  const rng = rngFor(matchId, 'score', secret);
  return { home: drawGoals(rng, strengths.home), away: drawGoals(rng, strengths.away) };
}

/** One outcome per selection of every market (D904), in the order of `generateMatch`. */
export function decideResults(matchId: string, secret: string | null = null): DemoMatchResults {
  const { home, away } = finalScore(matchId, secret);
  const winning: Record<string, ReadonlySet<string>> = {
    match_winner: new Set([home > away ? 'home' : home === away ? 'draw' : 'away']),
    double_chance: new Set(
      home > away
        ? ['home_or_draw', 'home_or_away']
        : home === away
          ? ['home_or_draw', 'draw_or_away']
          : ['home_or_away', 'draw_or_away'],
    ),
    total_goals: new Set([home + away > TOTAL_GOALS_LINE ? 'over' : 'under']),
    both_teams_to_score: new Set([home > 0 && away > 0 ? 'yes' : 'no']),
  };
  const template = generateMatch(matchId, new Date(0));
  return {
    matchId,
    outcomes: template.markets.flatMap((market) =>
      market.selections.map((selection) => ({
        market: market.market,
        selectionId: selection.selectionId,
        isWinning: winning[market.market]?.has(selection.label) ?? false,
      })),
    ),
  };
}

/** A fresh, valid match id (`M-` plus 12 hex characters). */
export function newMatchId(): string {
  const id = `M-${randomBytes(6).toString('hex')}`;
  return id.slice(0, MAX_ID_LENGTH);
}
