import type { DemoMatchResults } from 'contracts';
import { rngFor } from './seeded-rng';

/**
 * The results of the demo matches of 18de93a, kept for the bets that version left open when this
 * one was deployed (T47c): they must settle exactly as 18de93a would have settled them. That
 * version decided one final score per match id from the Poisson model of its four markets and the
 * result secret; the same function, with the same random draws in the same order, lives here.
 * Nothing new is ever priced or bet on this path: `legacy_bets` holds only the bets that existed
 * at the upgrade.
 */
/**
 * The instance of an event as the version before the fixture schedule drew it (90 minutes from a
 * per-event offset), frozen for the bets with an `LM-` leg it left open (`prefixture_bets`, D146).
 * The database has the same formula (`prefixture_event_instance`).
 */
export function prefixtureInstanceOf(eventId: string, at: Date): number {
  let sum = 0;
  for (const char of eventId) sum += char.charCodeAt(0);
  return Math.floor((at.getTime() - (sum % 90) * 60_000) / 5_400_000);
}

/**
 * The instance of an event as the first fixture schedule drew it (T67: 144 slots, a kickoff every
 * 30 minutes, every 3 days; minted ids as above), frozen for the bets open when the 12-hour schedule
 * was deployed (`prelive_bets`, D161). The database has the same formula (`prelive_event_instance`).
 */
export function preliveInstanceOf(eventId: string, at: Date): number {
  if (!eventId.startsWith('LM-')) return prefixtureInstanceOf(eventId, at);
  const kickoff = 1_767_571_200_000 + (Number(eventId.slice(3)) - 1) * 1_800_000;
  return Math.floor((at.getTime() - kickoff + 129_600_000) / 259_200_000);
}

const MAX_GOALS = 10;
const TOTAL_GOALS_LINE = 2.5;

function poissonPmf(lambda: number): number[] {
  const pmf: number[] = [];
  let term = Math.exp(-lambda);
  for (let goals = 0; goals <= MAX_GOALS; goals += 1) {
    pmf.push(term);
    term = (term * lambda) / (goals + 1);
  }
  return pmf;
}

/** Expected goals of the match, after the draws 18de93a made before them (teams, competition, live, minutes). */
function strengthsOf(matchId: string): { home: number; away: number } {
  const rng = rngFor(matchId, 'match');
  rng(); // home team
  rng(); // away team
  rng(); // competition
  rng(); // is live
  rng(); // minutes
  return { home: 0.8 + rng() * 1.4, away: 0.6 + rng() * 1.3 };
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

const MARKETS: readonly (readonly [string, readonly string[]])[] = [
  ['match_winner', ['home', 'draw', 'away']],
  ['double_chance', ['home_or_draw', 'home_or_away', 'draw_or_away']],
  ['total_goals', ['over', 'under']],
  ['both_teams_to_score', ['yes', 'no']],
];

/** One outcome per selection of the four markets of 18de93a, as that version returned them. */
export function decideLegacyResults(matchId: string, secret: string | null): DemoMatchResults {
  const strengths = strengthsOf(matchId);
  const rng = rngFor(matchId, 'score', secret);
  const home = drawGoals(rng, strengths.home);
  const away = drawGoals(rng, strengths.away);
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
  return {
    matchId,
    outcomes: MARKETS.flatMap(([market, labels]) =>
      labels.map((label) => ({
        market,
        selectionId: `${market}.${label}`,
        isWinning: winning[market]?.has(label) ?? false,
      })),
    ),
  };
}
