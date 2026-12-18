import { randomBytes } from 'node:crypto';
import {
  MARKET_DEFS,
  classifyDemoEvent,
  formatOdds,
  instanceOf,
  instanceStart,
  settleMarket,
  type DemoMatch,
  type DemoMatchResults,
  type MarketDef,
  type MatchFacts,
  type Side,
  type TeamEvent,
} from 'contracts';
import { poissonPmf, priceModel, share, type MatchModel } from './market-pricing';
import { rngFor } from './seeded-rng';

/**
 * Seeded demo matches (T08, D108; markets and timeline T47, D130). Everything derives from the
 * match id: the same id gives the same teams, the same odds and the same final facts, so the
 * front and the simulator can ask for the results of a match without the API keeping any state.
 * Only `startsAt` depends on the clock.
 *
 * Odds come from a Poisson model (goals, corners and cards per team) with a fixed bookmaker
 * margin, and the facts of the match (a timeline of goal, corner and card minutes) are drawn from
 * the same model, so favourites win more often and the odds are the true frequencies plus margin.
 */

/** Overround: the implied probabilities of a market add up to about 1.06. */
const MARGIN = 1.06;
const MIN_ODDS_SCALED = 101;
/**
 * No selection is priced from a probability below this (odds at most 188.68): a rare outcome is
 * never offered at a price above its fair one (T47a M2/M3), whatever the sampling noise.
 */
const MIN_PROBABILITY = 0.005;
const MAX_ODDS_SCALED = 99_999;
const MAX_ID_LENGTH = 64;
/** The view of a visitor with no player: a timeline no real player id can have (ids are never empty). */
const ANONYMOUS = '';
const HALF_MINUTES = 45;
const EVENTS_PER_HALF_CAP = 20;
const CATALOGUE_SIZE = 24;
const UPCOMING_WINDOW_MINUTES = 4 * 24 * 60;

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
/** Fictional Colombian clubs for the Colombian and CONMEBOL competitions. */
const TEAMS_CO = [
  'Leones de Antioquia',
  'Halcones del Caribe',
  'Cóndores de Boyacá',
  'Tigres del Llano',
  'Cafeteros FC',
  'Águilas del Pacífico',
  'Real Santander Sur',
  'Deportivo Magdalena',
  'Club Sabana',
  'Jaguares del Cauca',
  'Titanes de Bogotá',
  'Pumas del Tolima',
] as const;
interface League {
  readonly name: string;
  /** Absent for CONMEBOL: the flag shows a globe. */
  readonly countryCode?: string;
  readonly colombian: boolean;
}
/** Colombian football first (GANNAR is Colombian): repeated entries weigh the draw. */
const BETPLAY: League = { name: 'Liga BetPlay DIMAYOR', countryCode: 'CO', colombian: true };
const LEAGUES: readonly League[] = [
  BETPLAY,
  BETPLAY,
  BETPLAY,
  { name: 'Copa Colombia', countryCode: 'CO', colombian: true },
  { name: 'Copa Colombia', countryCode: 'CO', colombian: true },
  { name: 'CONMEBOL Libertadores', colombian: true },
  { name: 'CONMEBOL Sudamericana', colombian: true },
  { name: 'Premier League', countryCode: 'GB', colombian: false },
  { name: 'LaLiga', countryCode: 'ES', colombian: false },
  { name: 'Serie A', countryCode: 'IT', colombian: false },
  { name: 'Bundesliga', countryCode: 'DE', colombian: false },
];
/** Kickoffs of upcoming matches: 12:00 to 22:30 in America/Bogota (UTC-5, no daylight saving). */
const BOGOTA_OFFSET_MS = 5 * 3_600_000;
const FIRST_SLOT_MINUTES = 12 * 60;
const SLOTS_PER_DAY = 22;
const SLOT_MINUTES = 30;
const DAY_MS = 86_400_000;
/** Futures simulated to price a live match given the score so far. */
const LIVE_SIMULATIONS = 2000;
/** A live market with a selection above this probability is suspended. */
const DECIDED_ABOVE = 0.97;

/** Odds with margin as the contract string, clamped to the valid range (1.01..999.99 here). */
function priced(probability: number): string {
  const scaled = Math.round(100 / (Math.max(probability, MIN_PROBABILITY) * MARGIN));
  return formatOdds(BigInt(Math.min(MAX_ODDS_SCALED, Math.max(MIN_ODDS_SCALED, scaled))));
}

/** Unique within a match; the front pairs it with `market`. */
function selectionIdOf(market: string, label: string): string {
  return `${market}.${label}`;
}

interface Seed {
  readonly homeIndex: number;
  readonly awayIndex: number;
  readonly league: League;
  readonly isLive: boolean;
  readonly minutes: number;
  readonly upcomingMinutes: number;
  readonly model: MatchModel;
}

/** Every random choice of a match, drawn in a fixed order from one stream. */
function seedOf(matchId: string): Seed {
  const rng = rngFor(matchId, 'match');
  const homeIndex = Math.floor(rng() * TEAMS.length);
  const awayIndex = (homeIndex + 1 + Math.floor(rng() * (TEAMS.length - 1))) % TEAMS.length;
  const league = LEAGUES[Math.floor(rng() * LEAGUES.length)] ?? BETPLAY;
  // Only the catalogue plays live: the live pricing simulates the rest of the match, which must
  // never be triggered by an arbitrary id (T47a H2).
  const live = rng() < 0.4;
  const isLive = live && classifyDemoEvent(matchId) === 'catalogue';
  const minutes = 1 + Math.floor(rng() * 89);
  const goals = { home: 0.8 + rng() * 1.4, away: 0.6 + rng() * 1.3 };
  const corners = { home: 3.6 + goals.home * 1.5, away: 3 + goals.away * 1.4 };
  const cards = { home: 1.2 + rng() * 1.4, away: 1.2 + rng() * 1.4 };
  const upcomingMinutes = 5 + Math.floor(rng() * UPCOMING_WINDOW_MINUTES);
  return {
    homeIndex,
    awayIndex,
    league,
    isLive,
    minutes,
    upcomingMinutes,
    model: { goals, corners, cards },
  };
}

/** Probability of every selection of every market of a match (the price before margin). */
export function modelProbabilities(matchId: string): Record<string, number[]> {
  return priceModel(seedOf(matchId).model);
}

/** Kickoff of an upcoming match: a Bogota-hour slot (12:00-22:30) on one of the next days. */
function upcomingKickoff(now: Date, upcomingMinutes: number): Date {
  const localNow = now.getTime() - BOGOTA_OFFSET_MS;
  const dayStart =
    Math.floor(localNow / DAY_MS) * DAY_MS + Math.floor(upcomingMinutes / 1440) * DAY_MS;
  const slot = FIRST_SLOT_MINUTES + (upcomingMinutes % SLOTS_PER_DAY) * SLOT_MINUTES;
  const at = dayStart + slot * 60_000 + BOGOTA_OFFSET_MS;
  return new Date(at <= now.getTime() + 5 * 60_000 ? at + DAY_MS : at);
}

const countGoals = (events: readonly TeamEvent[], team: Side): number =>
  events.filter((event) => event.team === team).length;

/** Events up to and including `minute`: what a live match has shown so far. */
function elapsedOf(facts: MatchFacts, minute: number): MatchFacts {
  const upTo = (events: readonly TeamEvent[]): TeamEvent[] =>
    events.filter((event) => event.minute <= minute);
  return { goals: upTo(facts.goals), corners: upTo(facts.corners), cards: upTo(facts.cards) };
}

/** Where a match is in its play: the minute of the instance being played. */
interface Playing {
  readonly minute: number;
  readonly instance: number;
  /** Whose timeline: each player plays an instance of a match on a timeline of their own (T47b). */
  readonly playerId: string;
}

interface LivePrices {
  /** Only the markets still open, with the probability of each selection given the play so far. */
  readonly open: ReadonlyMap<string, readonly number[]>;
}
/**
 * Least recently used: a hit moves the entry to the back, the front is evicted (T47a H2). Prices
 * are keyed by the elapsed state of the match, not by the player (T47c): players who have seen the
 * same thing share one entry, so the work grows with the states, not with the viewers.
 */
const livePriceCache = new Map<string, LivePrices>();
const LIVE_CACHE_LIMIT = 1000;
/** Timelines are cheap to draw but drawn for every view; the same bounded cache keeps them. */
const timelineCache = new Map<string, MatchFacts>();
const TIMELINE_CACHE_LIMIT = 2000;
let simulationsRun = 0;

/**
 * Work budget of the live pricing (T47c): a miss costs ~35 ms of synchronous CPU, and the states
 * players can be in are many (their own timelines). At most `BUDGET_PER_SECOND` simulations per
 * second per process, with a burst of `BUDGET_BURST` (more than a whole catalogue for every demo
 * account). Beyond it a live match is shown with its clock and score but with no markets, which is
 * the safe answer (no price, no bet), and the miss is not cached so the next look retries.
 */
let budgetBurst = 120;
let budgetPerSecond = 6;
let budget = budgetBurst;
let budgetAt = performance.now();

/** Sets the allowance (tests that scan the catalogue lift it; the budget test sets it back). */
export function configureLiveBudget(burst: number, perSecond: number): void {
  budgetBurst = burst;
  budgetPerSecond = perSecond;
  budget = burst;
  budgetAt = performance.now();
}

function takeSimulation(): boolean {
  const now = performance.now();
  budget = Math.min(budgetBurst, budget + ((now - budgetAt) / 1000) * budgetPerSecond);
  budgetAt = now;
  if (budget < 1) return false;
  budget -= 1;
  return true;
}

/** How many live simulations ran since the last reset (a miss of the price cache costs ~35 ms). */
export function liveSimulationsRun(): number {
  return simulationsRun;
}

/** Empties the live caches and the counter (tests and the benchmark). */
export function resetLiveCache(): void {
  livePriceCache.clear();
  timelineCache.clear();
  simulationsRun = 0;
  budget = budgetBurst;
  budgetAt = performance.now();
}

function remember<T>(cache: Map<string, T>, limit: number, key: string, make: () => T): T {
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const value = make();
  if (cache.size >= limit) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, value);
  return value;
}

/** The player's timeline of an instance, from the cache when it was drawn before. */
function timelineOf(
  matchId: string,
  secret: string | null,
  instance: number,
  playerId: string,
): MatchFacts {
  return remember(
    timelineCache,
    TIMELINE_CACHE_LIMIT,
    `${matchId}|${String(instance)}|${playerId}|${secret ?? ''}`,
    () => drawFacts(matchId, secret, instance, playerId),
  );
}

/** What a viewer has seen so far, as a string: equal states give equal prices. */
function stateSignature(minute: number, elapsed: MatchFacts): string {
  const list = (events: readonly TeamEvent[]): string =>
    events.map((event) => `${String(event.minute)}${event.team === 'home' ? 'h' : 'a'}`).join(',');
  return `${String(minute)}|${list(elapsed.goals)}|${list(elapsed.corners)}|${list(elapsed.cards)}`;
}

/** The key of the live prices a player would be shown at `now`, for tests and the benchmark. */
export function liveStateKey(
  matchId: string,
  now: Date,
  secret: string | null,
  playerId = ANONYMOUS,
): string {
  const instance = instanceOf(matchId, now);
  const minute = liveMinute(matchId, now, instance);
  const elapsed = elapsedOf(timelineOf(matchId, secret, instance, playerId), minute);
  return `${matchId}|${stateSignature(minute, elapsed)}`;
}

/**
 * Prices a live match by simulating the rest of it from the model (same rates and time profile as
 * the real timeline) on top of what already happened. A market whose winner is the same in every
 * simulated future is decided and is suspended; the others carry conditional probabilities.
 */
function livePrices(
  matchId: string,
  seed: Seed,
  elapsed: MatchFacts,
  { minute }: Playing,
): LivePrices {
  simulationsRun += 1;
  // Seeded by the state, so two players in the same state would draw the same futures anyway.
  const rng = rngFor(matchId, `live-sim#${stateSignature(minute, elapsed)}`);
  const wins = new Map<string, number[]>(MARKET_DEFS.map((d) => [d.id, d.selections.map(() => 0)]));
  const rest = (
    events: readonly TeamEvent[],
    rates: { home: number; away: number },
  ): TeamEvent[] => [...events, ...drawStream(rng, rates, minute)];
  for (let run = 0; run < LIVE_SIMULATIONS; run += 1) {
    recordWins(wins, {
      goals: rest(elapsed.goals, seed.model.goals),
      corners: rest(elapsed.corners, seed.model.corners),
      cards: rest(elapsed.cards, seed.model.cards),
    });
  }
  const open = new Map<string, readonly number[]>();
  for (const [id, counts] of wins) {
    // Decided, or so close that the 1.01 odds floor would pay more than the fair price.
    const decided = counts.some((n) => n / LIVE_SIMULATIONS > DECIDED_ABOVE);
    if (!decided)
      // A selection that never occurred in the simulated futures is not offered; a rare one is
      // priced from an upper bound of its frequency (about two standard deviations above).
      open.set(
        id,
        counts.map((n) => (n === 0 ? 0 : Math.min(1, (n + 2 * Math.sqrt(n)) / LIVE_SIMULATIONS))),
      );
  }
  return { open };
}

/** Adds one simulated match to the win counts of every selection. */
function recordWins(wins: Map<string, number[]>, facts: MatchFacts): void {
  for (const def of MARKET_DEFS) {
    const counts = wins.get(def.id);
    if (counts === undefined) continue;
    for (const label of settleMarket(def.id, facts)) {
      const index = def.selections.indexOf(label);
      counts[index] = (counts[index] ?? 0) + 1;
    }
  }
}

function cachedLivePrices(
  matchId: string,
  seed: Seed,
  secret: string | null,
  playing: Playing,
): LivePrices {
  const { minute, instance } = playing;
  const elapsed = elapsedOf(timelineOf(matchId, secret, instance, playing.playerId), minute);
  const key = `${matchId}|${stateSignature(minute, elapsed)}`;
  if (!livePriceCache.has(key) && !takeSimulation()) return { open: new Map() };
  return remember(livePriceCache, LIVE_CACHE_LIMIT, key, () =>
    livePrices(matchId, seed, elapsed, playing),
  );
}

/** The minute of a live match at `now`: minutes since its instance kicked off, 1..90. */
function liveMinute(matchId: string, now: Date, instance: number): number {
  const elapsed = Math.floor((now.getTime() - instanceStart(matchId, instance).getTime()) / 60_000);
  return Math.min(90, Math.max(1, elapsed + 1));
}

/** The markets on offer and the probability of each selection: pre-match, or live and conditional. */
function offeredMarkets(
  matchId: string,
  seed: Seed,
  secret: string | null,
  playing: Playing,
): { def: MarketDef; probabilities: readonly number[] }[] {
  if (!seed.isLive) {
    const all = priceModel(seed.model);
    return MARKET_DEFS.map((def) => ({ def, probabilities: all[def.id] ?? [] }));
  }
  const { open } = cachedLivePrices(matchId, seed, secret, playing);
  return MARKET_DEFS.flatMap((def) => {
    const probabilities = open.get(def.id);
    return probabilities === undefined ? [] : [{ def, probabilities }];
  });
}

/**
 * The match of `matchId`. `now` only places `startsAt` (past when live, a Bogota-hour slot ahead
 * otherwise). A live match carries its clock and the score so far, from goals up to the current
 * minute of the secret timeline (never a later goal); the markets it offers are priced on that.
 */
export function generateMatch(
  matchId: string,
  now: Date,
  secret: string | null = null,
  playerId = ANONYMOUS,
): DemoMatch {
  const seed = seedOf(matchId);
  const pool = seed.league.colombian ? TEAMS_CO : TEAMS;
  const instance = instanceOf(matchId, now);
  const minute = liveMinute(matchId, now, instance);
  const startsAt = seed.isLive
    ? instanceStart(matchId, instance)
    : upcomingKickoff(now, seed.upcomingMinutes);
  const sofar = seed.isLive
    ? elapsedOf(timelineOf(matchId, secret, instance, playerId), minute)
    : undefined;
  return {
    matchId,
    competition: seed.league.name,
    ...(seed.league.countryCode === undefined ? {} : { countryCode: seed.league.countryCode }),
    homeTeam: pool[seed.homeIndex] ?? pool[0],
    awayTeam: pool[seed.awayIndex] ?? pool[1],
    startsAt: startsAt.toISOString(),
    isLive: seed.isLive,
    ...(sofar === undefined
      ? {}
      : {
          live: {
            minute,
            homeScore: countGoals(sofar.goals, 'home'),
            awayScore: countGoals(sofar.goals, 'away'),
          },
        }),
    markets: offeredMarkets(matchId, seed, secret, { minute, instance, playerId }).map(
      ({ def, probabilities }) => ({
        market: def.id,
        group: def.group,
        ...(def.line === undefined ? {} : { line: def.line }),
        isLive: seed.isLive,
        // A selection with no chance at all is not offered (never a 999.99 for nothing).
        selections: def.selections.flatMap((label, index) =>
          (probabilities[index] ?? 0) > 0
            ? [
                {
                  selectionId: selectionIdOf(def.id, label),
                  label,
                  odds: priced(probabilities[index] ?? 0),
                },
              ]
            : [],
        ),
      }),
    ),
  };
}

/** The seeded catalogue: a fixed set of match ids, soonest kickoff first (live ones lead). */
export function generateCatalogue(
  now: Date,
  secret: string | null = null,
  playerId = ANONYMOUS,
): DemoMatch[] {
  return Array.from({ length: CATALOGUE_SIZE }, (_, index) =>
    generateMatch(`LM-${String(index + 1).padStart(2, '0')}`, now, secret, playerId),
  ).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function drawCount(rng: () => number, lambda: number): number {
  const pmf = poissonPmf(lambda, EVENTS_PER_HALF_CAP);
  let remaining = rng();
  for (const [count, p] of pmf.entries()) {
    remaining -= p;
    if (remaining < 0) return count;
  }
  return EVENTS_PER_HALF_CAP;
}

/**
 * One stream of events after minute `after`: per team and half a Poisson count over the part of
 * the half still to play, minutes uniform inside it (the whole match when `after` is 0).
 */
function drawStream(
  rng: () => number,
  rates: { home: number; away: number },
  after = 0,
): TeamEvent[] {
  const events: (TeamEvent & { tie: number })[] = [];
  for (const team of ['home', 'away'] as const satisfies readonly Side[]) {
    for (const [start, end] of [
      [0, HALF_MINUTES],
      [HALF_MINUTES, 2 * HALF_MINUTES],
    ] as const) {
      const from = Math.max(start, after);
      if (from >= end) continue;
      const count = drawCount(rng, rates[team] * share(from, end));
      for (let n = 0; n < count; n += 1) {
        events.push({ minute: from + 1 + Math.floor(rng() * (end - from)), team, tie: rng() });
      }
    }
  }
  // Events of the same minute are ordered at random, not by team: "first goal" must not favour home.
  return events
    .sort((a, b) => a.minute - b.minute || a.tie - b.tie)
    .map(({ minute, team }) => ({ minute, team }));
}

/** What happens in the match: goals, corners and cards drawn from the model the odds come from. */
export function drawFacts(
  matchId: string,
  secret: string | null = null,
  instance = 0,
  playerId = ANONYMOUS,
): MatchFacts {
  const { model } = seedOf(matchId);
  const rng = rngFor(matchId, `timeline#${String(instance)}#${playerId}`, secret);
  return {
    goals: drawStream(rng, model.goals),
    corners: drawStream(rng, model.corners),
    cards: drawStream(rng, model.cards),
  };
}

/** One outcome per selection of every market (D904), in the order of `generateMatch`. */
export function decideResults(
  matchId: string,
  secret: string | null = null,
  instance = 0,
  playerId = ANONYMOUS,
): DemoMatchResults {
  const facts = drawFacts(matchId, secret, instance, playerId);
  return {
    matchId,
    outcomes: MARKET_DEFS.flatMap((def) => {
      const winning = new Set(settleMarket(def.id, facts));
      return def.selections.map((label) => ({
        market: def.id,
        selectionId: selectionIdOf(def.id, label),
        isWinning: winning.has(label),
      }));
    }),
  };
}

/** A fresh, valid match id (`M-` plus 12 hex characters). */
export function newMatchId(): string {
  const id = `M-${randomBytes(6).toString('hex')}`;
  return id.slice(0, MAX_ID_LENGTH);
}
