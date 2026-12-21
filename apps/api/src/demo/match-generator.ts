import { randomBytes } from 'node:crypto';
import {
  CATALOGUE_IDS,
  MARKET_DEFS,
  catalogueSlot,
  clockAt,
  formatOdds,
  instanceOf,
  parseOdds,
  matchMinute,
  realTimeOfMatchSecond,
  settleMarket,
  type DemoMatch,
  type DemoMatchResults,
  type MarketDef,
  type MatchClock,
  type MatchEvent,
  type MatchFacts,
  type Side,
  type TeamEvent,
} from 'contracts';
import { LEAGUES, fixtureOf, type League } from './fixtures';
import { LIVE_ODDS_POLICY_FLOOR } from './live-floor';
import { priceModel, share, type MatchModel } from './market-pricing';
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
const UPCOMING_WINDOW_MINUTES = 4 * 24 * 60;

/** Kickoffs of upcoming matches: 12:00 to 22:30 in America/Bogota (UTC-5, no daylight saving). */
const BOGOTA_OFFSET_MS = 5 * 3_600_000;
const FIRST_SLOT_MINUTES = 12 * 60;
const SLOTS_PER_DAY = 22;
const SLOT_MINUTES = 30;
const DAY_MS = 86_400_000;
/**
 * The list shows the fixtures that kick off within this window, besides the ones in play: 24 of
 * them, one every 3 minutes (D161). The list is polled every 5 s, so its size is what matters.
 */
const LIST_AHEAD_MS = 72 * 60_000;
/** A minted match draws its clubs from the first ones of its league, as before D161 added more. */
const MINTED_CLUB_POOL = 18;
/** After a goal or a red card the markets stay locked this long, then they are repriced. */
const SUSPENSION_MS = 8_000;
/** Share of the cards that are red (a minority); drawn apart from the timeline. */
const RED_CARD_SHARE = 0.08;
/** Futures simulated to price a live match given the score so far. */
const LIVE_SIMULATIONS = 2000;
/** A live market with a selection above this probability is suspended. */
const DECIDED_ABOVE = 0.97;

/** Odds with margin as the contract string, clamped to the valid range (1.01..999.99 here). */
function priced(probability: number): string {
  const scaled = Math.round(100 / (Math.max(probability, MIN_PROBABILITY) * MARGIN));
  return formatOdds(BigInt(Math.min(MAX_ODDS_SCALED, Math.max(MIN_ODDS_SCALED, scaled))));
}

/**
 * Live floor of the active rule set (`limits.minOdds.live`, D182): the demo flags a live selection
 * under it as closed. The reserve refuses it either way; the flag only lets the front say so.
 */
const LIVE_FLOOR_SCALED = parseOdds(LIVE_ODDS_POLICY_FLOOR);

/** Unique within a match; the front pairs it with `market`. */
function selectionIdOf(market: string, label: string): string {
  return `${market}.${label}`;
}

interface Seed {
  readonly leagueIndex: number;
  readonly homeIndex: number;
  readonly awayIndex: number;
  readonly upcomingMinutes: number;
  readonly model: MatchModel;
}

/**
 * The goal rates of a match. `pre-goals` is the model before D161 (about 2.75 goals a match),
 * kept for the bets that were open at that upgrade; `current` raises it to about 4.
 */
export type GoalModel = 'current' | 'pre-goals';

/**
 * The most goals a match is expected to have. From 4.6 up, over 0.5 goals would be more likely
 * than 99% and the lowest price, 1.01, would pay more than it is worth.
 */
const MAX_EXPECTED_GOALS = 4.6;

/** Goal rates from the two draws of a match; both models use the same two draws. */
function goalRates(homeDraw: number, awayDraw: number, goalModel: GoalModel): MatchModel['goals'] {
  if (goalModel === 'pre-goals') return { home: 0.8 + homeDraw * 1.4, away: 0.6 + awayDraw * 1.3 };
  const home = 1.55 + homeDraw * 1.4;
  const away = 1.15 + awayDraw * 1.3;
  const scale = Math.min(1, MAX_EXPECTED_GOALS / (home + away));
  return { home: home * scale, away: away * scale };
}

/**
 * Every random choice of a match, drawn in a fixed order from one stream. The order and the number
 * of draws never change: the model (and so the odds and the outcomes of every match id) stays what
 * it was before the fixture schedule (T67). The league and the clubs of a catalogue match come
 * from its fixture, not from here; a minted match takes them from the draws.
 */
function seedOf(matchId: string, goalModel: GoalModel = 'current'): Seed {
  const rng = rngFor(matchId, 'match');
  const homeDraw = rng();
  const awayDraw = rng();
  const leagueIndex = Math.floor(rng() * LEAGUES.length);
  rng(); // formerly the live flag
  rng(); // formerly the live minute
  const [homeStrength, awayStrength] = [rng(), rng()];
  const goals = goalRates(homeStrength, awayStrength, goalModel);
  // Corners follow the rates of before D161, so only the goals changed.
  const base = goalRates(homeStrength, awayStrength, 'pre-goals');
  const corners = { home: 3.6 + base.home * 1.5, away: 3 + base.away * 1.4 };
  const cards = { home: 1.2 + rng() * 1.4, away: 1.2 + rng() * 1.4 };
  const upcomingMinutes = 5 + Math.floor(rng() * UPCOMING_WINDOW_MINUTES);
  const homeIndex = Math.floor(homeDraw * MINTED_CLUB_POOL);
  const awayIndex =
    (homeIndex + 1 + Math.floor(awayDraw * (MINTED_CLUB_POOL - 1))) % MINTED_CLUB_POOL;
  return {
    leagueIndex,
    homeIndex,
    awayIndex,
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
const preMatchCache = new Map<string, Record<string, number[]>>();
const PRE_MATCH_CACHE_LIMIT = 500;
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
  preMatchCache.clear();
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
  const { clock } = clockOf(matchId, instance, now);
  const minute = matchMinute(clock);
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
  const wins: MarketWins[] = MARKET_DEFS.map((def) => ({
    def,
    counts: def.selections.map(() => 0),
  }));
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
  for (const { def, counts } of wins) {
    // Decided, or so close that the 1.01 odds floor would pay more than the fair price.
    const decided = counts.some((n) => n / LIVE_SIMULATIONS > DECIDED_ABOVE);
    if (!decided)
      // A selection that never occurred in the simulated futures is not offered; a rare one is
      // priced from an upper bound of its frequency (about two standard deviations above).
      open.set(
        def.id,
        counts.map((n) => (n === 0 ? 0 : Math.min(1, (n + 2 * Math.sqrt(n)) / LIVE_SIMULATIONS))),
      );
  }
  return { open };
}

/** The simulated wins of every selection of one market, in the order of its selections. */
interface MarketWins {
  readonly def: MarketDef;
  readonly counts: number[];
}

/** Adds one simulated match to the win counts, with the same settlement code as `settleMarket`. */
function recordWins(wins: readonly MarketWins[], facts: MatchFacts): void {
  for (const { def, counts } of wins) {
    for (const label of def.winners(facts)) {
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

/** The clock of a catalogue match in `instance` at `now`; a minted match never kicks off. */
function clockOf(
  matchId: string,
  instance: number,
  now: Date,
): { clock: MatchClock; kickoffMs: number } {
  const slot = catalogueSlot(matchId);
  const kickoffMs =
    slot < 0 ? Number.POSITIVE_INFINITY : fixtureOf(matchId, slot, instance).kickoff.getTime();
  return { clock: clockAt(kickoffMs, now.getTime()), kickoffMs };
}

/** The markets on offer and the probability of each selection: pre-match, or live and conditional. */
function offeredMarkets(
  matchId: string,
  seed: Seed,
  secret: string | null,
  playing: Playing | undefined,
): { def: MarketDef; probabilities: readonly number[] }[] {
  if (playing === undefined) {
    // Pure by match id (the model never changes), so it is kept: a list prices ~25 pre-matches.
    const all = remember(preMatchCache, PRE_MATCH_CACHE_LIMIT, matchId, () =>
      priceModel(seed.model),
    );
    return MARKET_DEFS.map((def) => ({ def, probabilities: all[def.id] ?? [] }));
  }
  const { open } = cachedLivePrices(matchId, seed, secret, playing);
  return MARKET_DEFS.flatMap((def) => {
    const probabilities = open.get(def.id);
    return probabilities === undefined ? [] : [{ def, probabilities }];
  });
}

/** Whose view of which instance of which match: the timeline is drawn from all four. */
export interface Viewer {
  readonly matchId: string;
  readonly secret: string | null;
  readonly instance: number;
  readonly playerId: string;
}

/** The type of each card of the timeline: a minority are red, drawn apart so no stream shifts. */
function cardTypes(viewer: Viewer, cards: readonly TeamEvent[]): MatchEvent['type'][] {
  const { matchId, secret, instance, playerId } = viewer;
  const rng = rngFor(matchId, `red#${String(instance)}#${playerId}`, secret);
  return cards.map(() => (rng() < RED_CARD_SHARE ? 'RED_CARD' : 'YELLOW_CARD'));
}

/** What the clock says has happened: goals, corners and cards up to the current minute, in order. */
function eventsOf(viewer: Viewer, facts: MatchFacts, minute: number): MatchEvent[] {
  const seen = elapsedOf(facts, minute);
  const kinds = cardTypes(viewer, facts.cards);
  const all: MatchEvent[] = [
    ...seen.goals.map((e): MatchEvent => ({ ...e, type: 'GOAL' })),
    ...seen.corners.map((e): MatchEvent => ({ ...e, type: 'CORNER' })),
    ...seen.cards.map((e, index): MatchEvent => ({ ...e, type: kinds[index] ?? 'YELLOW_CARD' })),
  ];
  return all.sort((a, b) => a.minute - b.minute);
}

/** The lock a goal or a red card of the current minute puts on the markets, while it lasts. */
function suspensionOf(
  events: readonly MatchEvent[],
  clock: MatchClock,
  kickoffMs: number,
  nowMs: number,
): { reason: 'GOAL' | 'RED_CARD'; until: string } | undefined {
  if (!clock.running) return undefined;
  const minute = matchMinute(clock);
  const trigger = events.find(
    (event) => event.minute === minute && (event.type === 'GOAL' || event.type === 'RED_CARD'),
  );
  if (trigger === undefined || (trigger.type !== 'GOAL' && trigger.type !== 'RED_CARD')) {
    return undefined;
  }
  const until = realTimeOfMatchSecond(kickoffMs, (minute - 1) * 60) + SUSPENSION_MS;
  return nowMs < until ? { reason: trigger.type, until: new Date(until).toISOString() } : undefined;
}

/** The fixture of a minted match: clubs from its draws, a Bogota-hour kickoff ahead, never live. */
function mintedMatch(matchId: string, now: Date): DemoMatch {
  const seed = seedOf(matchId);
  const league = LEAGUES[seed.leagueIndex] as League;
  return matchOf(matchId, now, {
    league,
    homeTeam: league.teams[seed.homeIndex] ?? '',
    awayTeam: league.teams[seed.awayIndex] ?? '',
    startsAt: upcomingKickoff(now, seed.upcomingMinutes),
    clock: { phase: 'PRE', elapsedSeconds: 0, running: false, isFinished: false },
  });
}

interface Shown {
  readonly league: League;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly startsAt: Date;
  readonly clock: MatchClock;
}

function matchOf(matchId: string, now: Date, shown: Shown, viewer?: Viewer): DemoMatch {
  const { league, clock } = shown;
  const isInPlay = clock.phase === '1H' || clock.phase === 'HT' || clock.phase === '2H';
  const minute = matchMinute(clock);
  const facts =
    viewer === undefined || clock.phase === 'PRE'
      ? undefined
      : timelineOf(matchId, viewer.secret, viewer.instance, viewer.playerId);
  const events = facts === undefined || viewer === undefined ? [] : eventsOf(viewer, facts, minute);
  const suspension = isInPlay
    ? suspensionOf(events, clock, shown.startsAt.getTime(), now.getTime())
    : undefined;
  const playing: Playing | undefined =
    isInPlay && viewer !== undefined
      ? {
          // Locked: the last price, from before the goal or the card that locked it.
          minute: suspension === undefined ? minute : minute - 1,
          instance: viewer.instance,
          playerId: viewer.playerId,
        }
      : undefined;
  const goals = (side: Side): number =>
    events.filter((event) => event.type === 'GOAL' && event.team === side).length;
  return {
    matchId,
    competition: league.name,
    ...(league.countryCode === undefined ? {} : { countryCode: league.countryCode }),
    homeTeam: shown.homeTeam,
    awayTeam: shown.awayTeam,
    startsAt: shown.startsAt.toISOString(),
    isLive: isInPlay,
    phase: clock.phase,
    asOf: now.toISOString(),
    ...(clock.phase === 'PRE'
      ? {}
      : {
          live: {
            minute,
            elapsedSeconds: clock.elapsedSeconds,
            running: clock.running,
            homeScore: goals('home'),
            awayScore: goals('away'),
            events,
            ...(suspension === undefined ? {} : { suspension }),
          },
        }),
    markets: isOffered(clock)
      ? marketsOf(offeredMarkets(matchId, seedOf(matchId), viewer?.secret ?? null, playing), {
          isLive: isInPlay,
          isSuspended: suspension !== undefined,
        })
      : [],
  };
}

/** The contract markets of the offered ones, with their prices. */
function marketsOf(
  offered: readonly { def: MarketDef; probabilities: readonly number[] }[],
  state: { isLive: boolean; isSuspended: boolean },
): DemoMatch['markets'] {
  return offered.map(({ def, probabilities }) => ({
    market: def.id,
    group: def.group,
    ...(def.line === undefined ? {} : { line: def.line }),
    isLive: state.isLive,
    isSuspended: state.isSuspended,
    // A selection with no chance at all is not offered (never a 999.99 for nothing).
    selections: def.selections.flatMap((label, index) => {
      const probability = probabilities[index] ?? 0;
      if (probability <= 0) return [];
      const odds = priced(probability);
      const isClosed = state.isLive && parseOdds(odds) < LIVE_FLOOR_SCALED;
      return [
        {
          selectionId: selectionIdOf(def.id, label),
          label,
          odds,
          ...(isClosed ? { closed: true as const } : {}),
        },
      ];
    }),
  }));
}

/** Nothing is offered from the final whistle on: a finished match is never bettable. */
function isOffered(clock: MatchClock): boolean {
  return clock.phase !== 'FT';
}

/**
 * The match of `matchId` as `playerId` sees it at `now`. A catalogue match is a fixture of the
 * schedule (T67): before kickoff it shows its pre-match prices; from kickoff it carries the clock,
 * the score and the events so far from the secret timeline of that player (never a later event) and
 * live prices on that state; from full time it shows the final score and offers nothing.
 */
export function generateMatch(
  matchId: string,
  now: Date,
  secret: string | null = null,
  playerId = ANONYMOUS,
): DemoMatch {
  const slot = catalogueSlot(matchId);
  if (slot < 0) return mintedMatch(matchId, now);
  const instance = instanceOf(matchId, now);
  const fixture = fixtureOf(matchId, slot, instance);
  return matchOf(
    matchId,
    now,
    {
      league: fixture.league,
      homeTeam: fixture.homeTeam,
      awayTeam: fixture.awayTeam,
      startsAt: fixture.kickoff,
      clock: clockAt(fixture.kickoff.getTime(), now.getTime()),
    },
    { matchId, secret, playerId, instance },
  );
}

/**
 * The schedule as the list shows it: what is in play or just finished (full time, for two
 * minutes), and what kicks off in the next 72 minutes; soonest first. A finished match is not here.
 */
export function generateCatalogue(
  now: Date,
  secret: string | null = null,
  playerId = ANONYMOUS,
): DemoMatch[] {
  return listedIds(now)
    .map((matchId) => generateMatch(matchId, now, secret, playerId))
    .sort(byKickoff);
}

/**
 * `generateCatalogue` for a request: pricing a match in play is tens of milliseconds of CPU and ten
 * are played at once (D161), so bets waiting on the event loop get a turn after each match.
 */
export async function listCatalogue(
  now: Date,
  secret: string | null = null,
  playerId = ANONYMOUS,
): Promise<DemoMatch[]> {
  const matches: DemoMatch[] = [];
  for (const matchId of listedIds(now)) {
    const match = generateMatch(matchId, now, secret, playerId);
    matches.push(match);
    if (match.isLive) await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return matches.sort(byKickoff);
}

const byKickoff = (a: DemoMatch, b: DemoMatch): number => a.startsAt.localeCompare(b.startsAt);

/** The catalogue matches the list holds at `now`. */
function listedIds(now: Date): string[] {
  return CATALOGUE_IDS.filter((matchId) => {
    const fixture = fixtureOf(matchId, catalogueSlot(matchId), instanceOf(matchId, now));
    const clock = clockAt(fixture.kickoff.getTime(), now.getTime());
    const isAhead =
      clock.phase === 'PRE' && fixture.kickoff.getTime() - now.getTime() <= LIST_AHEAD_MS;
    return isAhead || (clock.phase !== 'PRE' && !clock.isFinished);
  });
}

function drawCount(rng: () => number, lambda: number): number {
  // The terms of `poissonPmf`, computed only up to the one drawn: no array per draw (T113).
  let term = Math.exp(-lambda);
  let remaining = rng();
  for (let count = 0; count <= EVENTS_PER_HALF_CAP; count += 1) {
    remaining -= term;
    if (remaining < 0) return count;
    term = (term * lambda) / (count + 1);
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
export function factsOf(viewer: Viewer, goalModel: GoalModel): MatchFacts {
  const { matchId, secret, instance, playerId } = viewer;
  const { model } = seedOf(matchId, goalModel);
  const rng = rngFor(matchId, `timeline#${String(instance)}#${playerId}`, secret);
  return {
    goals: drawStream(rng, model.goals),
    corners: drawStream(rng, model.corners),
    cards: drawStream(rng, model.cards),
  };
}

/** `factsOf` the current model. */
export function drawFacts(
  matchId: string,
  secret: string | null = null,
  instance = 0,
  playerId = ANONYMOUS,
): MatchFacts {
  return factsOf({ matchId, secret, instance, playerId }, 'current');
}

/** One outcome per selection of every market (D904), in the order of `generateMatch`. */
export function resultsOf(viewer: Viewer, goalModel: GoalModel): DemoMatchResults {
  const facts = factsOf(viewer, goalModel);
  return {
    matchId: viewer.matchId,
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

/** `resultsOf` the current model. */
export function decideResults(
  matchId: string,
  secret: string | null = null,
  instance = 0,
  playerId = ANONYMOUS,
): DemoMatchResults {
  return resultsOf({ matchId, secret, instance, playerId }, 'current');
}

/** A fresh, valid match id (`M-` plus 12 hex characters). */
export function newMatchId(): string {
  const id = `M-${randomBytes(6).toString('hex')}`;
  return id.slice(0, MAX_ID_LENGTH);
}
