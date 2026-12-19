/**
 * Football markets and their settlement (T47, D130). Every market is a pure function of the facts
 * of a match (goal, corner and card events with their minute), so the API, the BFF and the
 * simulator settle with the very same code. Every market has exactly one winning selection for
 * every outcome (two for double chance, which is "two of three" by definition): no void, no push.
 */

export type Side = 'home' | 'away';
export type Trio = 'home' | 'draw' | 'away';

export interface TeamEvent {
  /** Whole minute 1..90. Minute 45 is the first half, 46 the second. */
  readonly minute: number;
  readonly team: Side;
}

/** What happened in a match; events are in the order they happened. */
export interface MatchFacts {
  readonly goals: readonly TeamEvent[];
  readonly corners: readonly TeamEvent[];
  readonly cards: readonly TeamEvent[];
}

export interface MarketDef {
  /** Unique within a match: `total_goals_2_5`. */
  readonly id: string;
  /** Market family, translated by the UI: `total_goals`. */
  readonly group: string;
  /** Line as shown to the player (`2.5`, `-1`, `15-30`). */
  readonly line?: string;
  readonly selections: readonly string[];
  /** The winning selections: one, or two for double chance. */
  readonly winners: (facts: MatchFacts) => readonly string[];
}

export const HALF_MINUTE = 45;
export const MATCH_MINUTES = 90;

const GOAL_LINES = ['0.5', '1.5', '2.5', '3.5', '4.5', '5.5'] as const;
const TEAM_LINES = ['0.5', '1.5', '2.5', '3.5'] as const;
const HALF_LINES = ['0.5', '1.5', '2.5'] as const;
const HANDICAPS = [-2, -1, 1, 2] as const;
const CORNER_HANDICAPS = [-3, -2, -1, 1, 2, 3] as const;
const INTERVALS = [
  [0, 15],
  [15, 30],
  [30, 45],
  [45, 60],
  [60, 75],
  [75, 90],
] as const;
const MINUTES_AT = [30, 70] as const;
const SCORE_GRID = 3;
const TRIO: readonly Trio[] = ['home', 'draw', 'away'];

/** A score for tests and callers that only know the result: goals spread over the match. */
export function factsFromScore(home: number, away: number): MatchFacts {
  const goals: TeamEvent[] = [];
  for (let n = 0; n < home; n += 1) goals.push({ minute: 1 + ((n * 7) % 90), team: 'home' });
  for (let n = 0; n < away; n += 1) goals.push({ minute: 1 + ((n * 11 + 3) % 90), team: 'away' });
  goals.sort((a, b) => a.minute - b.minute);
  return { goals, corners: [], cards: [] };
}

/** Events in minutes (from, to], per team. */
function count(events: readonly TeamEvent[], team: Side, from = 0, to = MATCH_MINUTES): number {
  // A plain loop: pricing a match in play counts events millions of times (T113), no array per call.
  let found = 0;
  for (const e of events) if (e.team === team && e.minute > from && e.minute <= to) found += 1;
  return found;
}

const trio = (home: number, away: number): Trio =>
  home > away ? 'home' : home === away ? 'draw' : 'away';

const lineId = (line: string | number): string => {
  const text = String(line);
  if (typeof line === 'number') return line < 0 ? `m${String(-line)}` : `p${text}`;
  return text.replaceAll('.', '_').replaceAll('-', '_');
};
const signed = (n: number): string => (n > 0 ? `+${String(n)}` : String(n));

function overUnder(
  group: string,
  line: string,
  total: (f: MatchFacts) => number,
  id = `${group}_${lineId(line)}`,
): MarketDef {
  return {
    id,
    group,
    line,
    selections: ['over', 'under'],
    winners: (f) => [total(f) > Number(line) ? 'over' : 'under'],
  };
}

function trioMarket(
  id: string,
  group: string,
  result: (f: MatchFacts) => Trio,
  line?: string,
): MarketDef {
  return {
    id,
    group,
    ...(line === undefined ? {} : { line }),
    selections: TRIO,
    winners: (f) => [result(f)],
  };
}

/** First (or last) event: the team, or the `none` label when there was none. */
function firstLast(
  id: string,
  events: (f: MatchFacts) => readonly TeamEvent[],
  none: string,
  last: boolean,
): MarketDef {
  return {
    id,
    group: id,
    selections: ['home', 'away', none],
    winners: (f) => {
      const list = events(f);
      const pick = last ? list.at(-1) : list[0];
      return [pick === undefined ? none : pick.team];
    },
  };
}

const goalsOf = (team: Side, from?: number, to?: number) => (f: MatchFacts) =>
  count(f.goals, team, from, to);
const total = (f: MatchFacts, from?: number, to?: number): number =>
  count(f.goals, 'home', from, to) + count(f.goals, 'away', from, to);
const goalTrio =
  (from: number, to: number) =>
  (f: MatchFacts): Trio =>
    trio(count(f.goals, 'home', from, to), count(f.goals, 'away', from, to));

function fullTimeMarkets(): MarketDef[] {
  const defs: MarketDef[] = [
    trioMarket('match_winner', 'match_winner', goalTrio(0, MATCH_MINUTES)),
    {
      id: 'double_chance',
      group: 'double_chance',
      selections: ['home_or_draw', 'home_or_away', 'draw_or_away'],
      winners: (f) => {
        const r = goalTrio(0, MATCH_MINUTES)(f);
        return r === 'home'
          ? ['home_or_draw', 'home_or_away']
          : r === 'draw'
            ? ['home_or_draw', 'draw_or_away']
            : ['home_or_away', 'draw_or_away'];
      },
    },
    {
      id: 'both_teams_to_score',
      group: 'both_teams_to_score',
      selections: ['yes', 'no'],
      winners: (f) => [goalsOf('home')(f) > 0 && goalsOf('away')(f) > 0 ? 'yes' : 'no'],
    },
  ];
  for (const line of GOAL_LINES) defs.push(overUnder('total_goals', line, (f) => total(f)));
  for (const line of TEAM_LINES) {
    defs.push(overUnder('home_total_goals', line, goalsOf('home')));
    defs.push(overUnder('away_total_goals', line, goalsOf('away')));
  }
  return defs;
}

function scoreMarkets(): MarketDef[] {
  const defs: MarketDef[] = [];
  const exact = ['0', '1', '2', '3', '4', '5', '6_plus'];
  defs.push({
    id: 'exact_goals',
    group: 'exact_goals',
    selections: exact,
    winners: (f) => {
      const n = total(f);
      return [n >= 6 ? '6_plus' : String(n)];
    },
  });
  const grid: string[] = [];
  for (let h = 0; h <= SCORE_GRID; h += 1) {
    for (let a = 0; a <= SCORE_GRID; a += 1) grid.push(`${String(h)}_${String(a)}`);
  }
  defs.push({
    id: 'correct_score',
    group: 'correct_score',
    selections: [...grid, 'other'],
    winners: (f) => {
      const key = `${String(goalsOf('home')(f))}_${String(goalsOf('away')(f))}`;
      return [grid.includes(key) ? key : 'other'];
    },
  });
  defs.push({
    id: 'winning_margin',
    group: 'winning_margin',
    selections: [
      'home_by_1',
      'home_by_2',
      'home_by_3_plus',
      'draw',
      'away_by_1',
      'away_by_2',
      'away_by_3_plus',
    ],
    winners: (f) => {
      const diff = goalsOf('home')(f) - goalsOf('away')(f);
      if (diff === 0) return ['draw'];
      const size = Math.abs(diff) >= 3 ? '3_plus' : String(Math.abs(diff));
      return [`${diff > 0 ? 'home' : 'away'}_by_${size}`];
    },
  });
  for (const handicap of HANDICAPS) {
    defs.push(
      trioMarket(
        `handicap_3way_${lineId(handicap)}`,
        'handicap_3way',
        (f) => trio(goalsOf('home')(f) + handicap, goalsOf('away')(f)),
        signed(handicap),
      ),
    );
  }
  return defs;
}

function halfMarkets(): MarketDef[] {
  const defs: MarketDef[] = [];
  defs.push(
    trioMarket('first_half_winner', 'first_half_winner', goalTrio(0, HALF_MINUTE)),
    trioMarket('second_half_winner', 'second_half_winner', goalTrio(HALF_MINUTE, MATCH_MINUTES)),
  );
  const htft = TRIO.flatMap((ht) => TRIO.map((ft) => `${ht}_${ft}`));
  defs.push({
    id: 'half_time_full_time',
    group: 'half_time_full_time',
    selections: htft,
    winners: (f) => [`${goalTrio(0, HALF_MINUTE)(f)}_${goalTrio(0, MATCH_MINUTES)(f)}`],
  });
  for (const line of HALF_LINES) {
    defs.push(overUnder('first_half_total_goals', line, (f) => total(f, 0, HALF_MINUTE)));
    defs.push(
      overUnder('second_half_total_goals', line, (f) => total(f, HALF_MINUTE, MATCH_MINUTES)),
    );
  }
  defs.push({
    id: 'both_halves_over_0_5',
    group: 'both_halves_over_0_5',
    selections: ['yes', 'no'],
    winners: (f) => [
      total(f, 0, HALF_MINUTE) > 0 && total(f, HALF_MINUTE, MATCH_MINUTES) > 0 ? 'yes' : 'no',
    ],
  });
  for (const [from, to] of INTERVALS) {
    defs.push(
      trioMarket(
        `interval_result_${String(from)}_${String(to)}`,
        'interval_result',
        goalTrio(from, to),
        `${String(from)}-${String(to)}`,
      ),
    );
  }
  for (const minute of MINUTES_AT) {
    defs.push(
      trioMarket(
        `result_at_minute_${String(minute)}`,
        'result_at_minute',
        goalTrio(0, minute),
        String(minute),
      ),
    );
  }
  return defs;
}

function eventMarkets(): MarketDef[] {
  const defs: MarketDef[] = [];
  defs.push(
    firstLast('first_goal', (f) => f.goals, 'no_goal', false),
    firstLast('last_goal', (f) => f.goals, 'no_goal', true),
    trioMarket('corners_1x2', 'corners_1x2', (f) =>
      trio(count(f.corners, 'home'), count(f.corners, 'away')),
    ),
  );
  for (const handicap of CORNER_HANDICAPS) {
    defs.push(
      trioMarket(
        `corners_handicap_3way_${lineId(handicap)}`,
        'corners_handicap_3way',
        (f) => trio(count(f.corners, 'home') + handicap, count(f.corners, 'away')),
        signed(handicap),
      ),
    );
  }
  defs.push(
    firstLast('first_corner', (f) => f.corners, 'no_corner', false),
    firstLast('last_corner', (f) => f.corners, 'no_corner', true),
    trioMarket('cards_1x2', 'cards_1x2', (f) =>
      trio(count(f.cards, 'home'), count(f.cards, 'away')),
    ),
    firstLast('first_card', (f) => f.cards, 'no_card', false),
  );
  return defs;
}

function build(): MarketDef[] {
  return [...fullTimeMarkets(), ...scoreMarkets(), ...halfMarkets(), ...eventMarkets()];
}

/** Every market of a match, in display order. */
export const MARKET_DEFS: readonly MarketDef[] = build();

const BY_ID: ReadonlyMap<string, MarketDef> = new Map(MARKET_DEFS.map((def) => [def.id, def]));

export function marketDef(id: string): MarketDef | undefined {
  return BY_ID.get(id);
}

/** The winning selections of one market; throws for an unknown market (never a silent void). */
export function settleMarket(id: string, facts: MatchFacts): readonly string[] {
  const def = BY_ID.get(id);
  if (def === undefined) throw new RangeError(`unknown market ${id}`);
  return def.winners(facts);
}
