import { describe, expect, it } from 'vitest';
import {
  MARKET_DEFS,
  factsFromScore,
  marketDef,
  settleMarket,
  type MatchFacts,
  type TeamEvent,
} from '../src/markets';

const MAX = 10;
const noEvents: readonly TeamEvent[] = [];
const goal = (minute: number, team: 'home' | 'away'): TeamEvent => ({ minute, team });
const withGoals = (goals: TeamEvent[], extra: Partial<MatchFacts> = {}): MatchFacts => ({
  goals,
  corners: noEvents,
  cards: noEvents,
  ...extra,
});
/** Every market has its winners among its own selections: one, or two for double chance. */
function expectWinnerCounts(facts: MatchFacts, context: string): void {
  for (const def of MARKET_DEFS) {
    const won = settleMarket(def.id, facts);
    for (const label of won) expect(def.selections).toContain(label);
    expect(won.length, `${def.id} ${context}`).toBe(def.group === 'double_chance' ? 2 : 1);
  }
}
const winners = (id: string, facts: MatchFacts): readonly string[] => settleMarket(id, facts);

const CATALOGUE_GROUPS = [
  'match_winner',
  'double_chance',
  'both_teams_to_score',
  'total_goals',
  'home_total_goals',
  'away_total_goals',
  'exact_goals',
  'correct_score',
  'winning_margin',
  'handicap_3way',
  'first_half_winner',
  'second_half_winner',
  'half_time_full_time',
  'first_half_total_goals',
  'second_half_total_goals',
  'both_halves_over_0_5',
  'interval_result',
  'result_at_minute',
  'first_goal',
  'last_goal',
  'corners_1x2',
  'corners_handicap_3way',
  'first_corner',
  'last_corner',
  'cards_1x2',
  'first_card',
];

describe('T47 markets: every outcome has winners, never void or push', () => {
  it('has unique market ids and unique selection labels in each market', () => {
    const ids = MARKET_DEFS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of MARKET_DEFS) {
      expect(new Set(def.selections).size).toBe(def.selections.length);
    }
  });

  it('settles exactly one selection for every score 0..10 x 0..10 (two for double chance)', () => {
    for (let home = 0; home <= MAX; home += 1) {
      for (let away = 0; away <= MAX; away += 1) {
        expectWinnerCounts(factsFromScore(home, away), `${String(home)}-${String(away)}`);
      }
    }
  });

  it('settles exactly one selection on random timelines (goals, corners, cards)', () => {
    let state = 12345;
    const next = (n: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % n;
    };
    const events = (max: number): TeamEvent[] =>
      Array.from({ length: next(max) }, () => ({
        minute: 1 + next(90),
        team: next(2) === 0 ? ('home' as const) : ('away' as const),
      })).sort((a, b) => a.minute - b.minute);
    for (let round = 0; round < 500; round += 1) {
      const facts: MatchFacts = { goals: events(9), corners: events(25), cards: events(9) };
      expectWinnerCounts(facts, `round ${String(round)}`);
    }
  });

  it('prices the catalogue the owner asked for', () => {
    const groups = new Set(MARKET_DEFS.map((m) => m.group));
    for (const group of CATALOGUE_GROUPS) {
      expect(groups, group).toContain(group);
    }
    expect(marketDef('total_goals_2_5')?.line).toBe('2.5');
    expect(marketDef('total_goals_0_5')).toBeDefined();
    expect(marketDef('total_goals_5_5')).toBeDefined();
    expect(MARKET_DEFS.some((m) => /asian|draw_no_bet/.test(m.group))).toBe(false);
  });
});

describe('T47 markets: known cases', () => {
  it('settles the line markets at the line, never on it', () => {
    const facts = factsFromScore(2, 1);
    expect(winners('total_goals_2_5', facts)).toEqual(['over']);
    expect(winners('total_goals_3_5', facts)).toEqual(['under']);
    expect(winners('home_total_goals_1_5', facts)).toEqual(['over']);
    expect(winners('away_total_goals_1_5', facts)).toEqual(['under']);
  });

  it('settles exact goals, correct score, margin and handicap', () => {
    expect(winners('exact_goals', factsFromScore(4, 3))).toEqual(['6_plus']);
    expect(winners('exact_goals', factsFromScore(1, 1))).toEqual(['2']);
    expect(winners('correct_score', factsFromScore(2, 1))).toEqual(['2_1']);
    expect(winners('correct_score', factsFromScore(4, 0))).toEqual(['other']);
    expect(winners('winning_margin', factsFromScore(3, 0))).toEqual(['home_by_3_plus']);
    expect(winners('winning_margin', factsFromScore(0, 0))).toEqual(['draw']);
    expect(winners('winning_margin', factsFromScore(1, 2))).toEqual(['away_by_1']);
    // Home -1: 2-1 becomes 1-1, a draw.
    expect(winners('handicap_3way_m1', factsFromScore(2, 1))).toEqual(['draw']);
    expect(winners('handicap_3way_p1', factsFromScore(0, 1))).toEqual(['draw']);
    expect(winners('handicap_3way_p2', factsFromScore(0, 1))).toEqual(['home']);
  });
});

describe('T47 markets: timeline cases', () => {
  it('settles the half and interval markets from the goal minutes', () => {
    const facts = withGoals([
      goal(10, 'home'),
      goal(44, 'away'),
      goal(46, 'away'),
      goal(80, 'home'),
    ]);
    expect(winners('first_half_winner', facts)).toEqual(['draw']);
    expect(winners('second_half_winner', facts)).toEqual(['draw']);
    expect(winners('half_time_full_time', facts)).toEqual(['draw_draw']);
    expect(winners('first_half_total_goals_1_5', facts)).toEqual(['over']);
    expect(winners('second_half_total_goals_2_5', facts)).toEqual(['under']);
    expect(winners('both_halves_over_0_5', facts)).toEqual(['yes']);
    expect(winners('interval_result_0_15', facts)).toEqual(['home']);
    expect(winners('interval_result_15_30', facts)).toEqual(['draw']);
    expect(winners('interval_result_30_45', facts)).toEqual(['away']);
    expect(winners('interval_result_45_60', facts)).toEqual(['away']);
    expect(winners('interval_result_75_90', facts)).toEqual(['home']);
    expect(winners('result_at_minute_30', facts)).toEqual(['home']);
    expect(winners('result_at_minute_70', facts)).toEqual(['away']);
    expect(winners('first_goal', facts)).toEqual(['home']);
    expect(winners('last_goal', facts)).toEqual(['home']);
  });

  it('puts minute 45 in the first half and minute 46 in the second', () => {
    const facts = withGoals([goal(45, 'home'), goal(46, 'away'), goal(90, 'away')]);
    expect(winners('first_half_winner', facts)).toEqual(['home']);
    expect(winners('second_half_winner', facts)).toEqual(['away']);
    expect(winners('half_time_full_time', facts)).toEqual(['home_away']);
    expect(winners('interval_result_30_45', facts)).toEqual(['home']);
    expect(winners('interval_result_75_90', facts)).toEqual(['away']);
  });

  it('settles "no goal" on first and last goal, corner and card', () => {
    const none = withGoals([]);
    expect(winners('first_goal', none)).toEqual(['no_goal']);
    expect(winners('last_goal', none)).toEqual(['no_goal']);
    expect(winners('first_corner', none)).toEqual(['no_corner']);
    expect(winners('last_corner', none)).toEqual(['no_corner']);
    expect(winners('first_card', none)).toEqual(['no_card']);
    expect(winners('both_halves_over_0_5', none)).toEqual(['no']);
  });

  it('settles corners and cards from their own events', () => {
    const facts = withGoals([], {
      corners: [goal(3, 'away'), goal(20, 'home'), goal(21, 'home'), goal(80, 'home')],
      cards: [goal(30, 'away'), goal(31, 'away')],
    });
    expect(winners('corners_1x2', facts)).toEqual(['home']);
    expect(winners('corners_handicap_3way_m1', facts)).toEqual(['home']);
    expect(winners('corners_handicap_3way_m2', facts)).toEqual(['draw']);
    expect(winners('corners_handicap_3way_m3', facts)).toEqual(['away']);
    expect(winners('first_corner', facts)).toEqual(['away']);
    expect(winners('last_corner', facts)).toEqual(['home']);
    expect(winners('cards_1x2', facts)).toEqual(['away']);
    expect(winners('first_card', facts)).toEqual(['away']);
  });
});
