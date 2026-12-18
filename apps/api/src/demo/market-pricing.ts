import { HALF_MINUTE, MARKET_DEFS, MATCH_MINUTES, type MarketDef } from 'contracts';

/**
 * The match model every market is priced from (T47, D130). Goals, corners and cards are
 * independent Poisson streams per team; the time profile gives the first half `FIRST_HALF_SHARE`
 * of the events and the second the rest, spread evenly inside each half. The timeline the result
 * is drawn from (`drawFacts`) uses the very same rates and profile, so the odds are the true
 * frequencies of the drawn matches plus the margin.
 */
export interface MatchModel {
  readonly goals: { readonly home: number; readonly away: number };
  readonly corners: { readonly home: number; readonly away: number };
  readonly cards: { readonly home: number; readonly away: number };
}

export const FIRST_HALF_SHARE = 0.45;
const GOALS_CAP = 14;
const CORNERS_CAP = 34;

/** Share of the events of a match that fall in minutes (from, to]. */
export function share(from: number, to: number): number {
  const first = Math.max(0, Math.min(to, HALF_MINUTE) - Math.max(from, 0));
  const second = Math.max(0, Math.min(to, MATCH_MINUTES) - Math.max(from, HALF_MINUTE));
  return (first * FIRST_HALF_SHARE + second * (1 - FIRST_HALF_SHARE)) / HALF_MINUTE;
}

export function poissonPmf(lambda: number, cap: number): number[] {
  const pmf: number[] = [];
  let term = Math.exp(-lambda);
  for (let n = 0; n <= cap; n += 1) {
    pmf.push(term);
    term = (term * lambda) / (n + 1);
  }
  return pmf;
}

/** P(home - away = d) for two independent Poisson counts, normalised over the truncation. */
function diffPmf(home: number, away: number, cap: number): Map<number, number> {
  const h = poissonPmf(home, cap);
  const a = poissonPmf(away, cap);
  const out = new Map<number, number>();
  let total = 0;
  for (let i = 0; i <= cap; i += 1) {
    for (let j = 0; j <= cap; j += 1) {
      const p = (h[i] ?? 0) * (a[j] ?? 0);
      total += p;
      out.set(i - j, (out.get(i - j) ?? 0) + p);
    }
  }
  for (const [d, p] of out) out.set(d, p / total);
  return out;
}

const mass = (pmf: Map<number, number>, test: (d: number) => boolean): number => {
  let sum = 0;
  for (const [d, p] of pmf) if (test(d)) sum += p;
  return sum;
};

const trioOf = (pmf: Map<number, number>, shift = 0): number[] => [
  mass(pmf, (d) => d + shift > 0),
  mass(pmf, (d) => d + shift === 0),
  mass(pmf, (d) => d + shift < 0),
];

const overOf = (lambda: number, line: number, cap = GOALS_CAP * 2): number => {
  const pmf = poissonPmf(lambda, cap);
  const total = pmf.reduce((a, b) => a + b, 0);
  return pmf.reduce((sum, p, n) => (n > line ? sum + p / total : sum), 0);
};

const overUnder = (lambda: number, line: string): number[] => {
  const over = overOf(lambda, Number(line));
  return [over, 1 - over];
};

/** First (or last) event of a stream: home, away, none. Same for both ends of a Poisson stream. */
function firstLast(home: number, away: number): number[] {
  const all = home + away;
  const none = Math.exp(-all);
  return [(home / all) * (1 - none), (away / all) * (1 - none), none];
}

function correctScore(def: MarketDef, model: MatchModel): number[] {
  const h = poissonPmf(model.goals.home, GOALS_CAP);
  const a = poissonPmf(model.goals.away, GOALS_CAP);
  let total = 0;
  for (const x of h) for (const y of a) total += x * y;
  const grid = def.selections.slice(0, -1).map((label) => {
    const [i = 0, j = 0] = label.split('_').map(Number);
    return ((h[i] ?? 0) * (a[j] ?? 0)) / total;
  });
  return [...grid, 1 - grid.reduce((x, y) => x + y, 0)];
}

interface Ctx {
  readonly def: MarketDef;
  readonly model: MatchModel;
  readonly line: string;
  readonly both: number;
  readonly full: Map<number, number>;
  /** 1x2 of the goals scored between two minutes. */
  readonly half: (from: number, to: number) => number[];
}

function context(def: MarketDef, model: MatchModel): Ctx {
  const { goals } = model;
  return {
    def,
    model,
    line: def.line ?? '',
    both: goals.home + goals.away,
    full: diffPmf(goals.home, goals.away, GOALS_CAP),
    half: (from, to) =>
      trioOf(diffPmf(goals.home * share(from, to), goals.away * share(from, to), GOALS_CAP)),
  };
}

function priceFullTime(c: Ctx): number[] | undefined {
  const { def, model, line, both, full } = c;
  const { goals } = model;
  switch (def.group) {
    case 'match_winner':
      return trioOf(full);
    case 'double_chance': {
      const [h = 0, d = 0, a = 0] = trioOf(full);
      return [h + d, h + a, d + a];
    }
    case 'both_teams_to_score': {
      const yes = (1 - Math.exp(-goals.home)) * (1 - Math.exp(-goals.away));
      return [yes, 1 - yes];
    }
    case 'total_goals':
      return overUnder(both, line);
    case 'home_total_goals':
      return overUnder(goals.home, line);
    case 'away_total_goals':
      return overUnder(goals.away, line);
    case 'exact_goals': {
      const pmf = poissonPmf(both, GOALS_CAP * 2);
      const head = pmf.slice(0, 6);
      return [...head, 1 - head.reduce((x, y) => x + y, 0)];
    }
    case 'correct_score':
      return correctScore(def, model);
    case 'winning_margin': {
      const m = (test: (d: number) => boolean): number => mass(full, test);
      return [
        m((d) => d === 1),
        m((d) => d === 2),
        m((d) => d >= 3),
        m((d) => d === 0),
        m((d) => d === -1),
        m((d) => d === -2),
        m((d) => d <= -3),
      ];
    }
    case 'handicap_3way':
      return trioOf(full, Number(line));
    default:
      return undefined;
  }
}

function priceHalves(c: Ctx): number[] | undefined {
  const { def, model, line, both, half } = c;
  const { goals } = model;
  switch (def.group) {
    case 'first_half_winner':
      return half(0, HALF_MINUTE);
    case 'second_half_winner':
      return half(HALF_MINUTE, MATCH_MINUTES);
    case 'half_time_full_time': {
      const first = diffPmf(
        goals.home * share(0, HALF_MINUTE),
        goals.away * share(0, HALF_MINUTE),
        GOALS_CAP,
      );
      const second = diffPmf(
        goals.home * share(HALF_MINUTE, MATCH_MINUTES),
        goals.away * share(HALF_MINUTE, MATCH_MINUTES),
        GOALS_CAP,
      );
      const out = new Array<number>(9).fill(0);
      const rank = (d: number): number => (d > 0 ? 0 : d === 0 ? 1 : 2);
      for (const [d1, p1] of first) {
        for (const [d2, p2] of second) {
          const slot = rank(d1) * 3 + rank(d1 + d2);
          out[slot] = (out[slot] ?? 0) + p1 * p2;
        }
      }
      return out;
    }
    case 'first_half_total_goals':
      return overUnder(both * share(0, HALF_MINUTE), line);
    case 'second_half_total_goals':
      return overUnder(both * share(HALF_MINUTE, MATCH_MINUTES), line);
    case 'both_halves_over_0_5': {
      const yes =
        (1 - Math.exp(-both * share(0, HALF_MINUTE))) *
        (1 - Math.exp(-both * share(HALF_MINUTE, MATCH_MINUTES)));
      return [yes, 1 - yes];
    }
    case 'interval_result': {
      const [from = 0, to = 0] = line.split('-').map(Number);
      return half(from, to);
    }
    case 'result_at_minute':
      return half(0, Number(line));
    default:
      return undefined;
  }
}

function priceEvents(c: Ctx): number[] | undefined {
  const { def, model, line } = c;
  const { goals, corners, cards } = model;
  switch (def.group) {
    case 'first_goal':
    case 'last_goal':
      return firstLast(goals.home, goals.away);
    case 'corners_1x2':
      return trioOf(diffPmf(corners.home, corners.away, CORNERS_CAP));
    case 'corners_handicap_3way':
      return trioOf(diffPmf(corners.home, corners.away, CORNERS_CAP), Number(line));
    case 'first_corner':
    case 'last_corner':
      return firstLast(corners.home, corners.away);
    case 'cards_1x2':
      return trioOf(diffPmf(cards.home, cards.away, GOALS_CAP));
    case 'first_card':
      return firstLast(cards.home, cards.away);
    default:
      return undefined;
  }
}

/** Probabilities of the selections of one market, in `def.selections` order. */
function priceOne(def: MarketDef, model: MatchModel): number[] {
  const c = context(def, model);
  const prices = priceFullTime(c) ?? priceHalves(c) ?? priceEvents(c);
  if (prices === undefined) throw new RangeError(`no price for market group ${def.group}`);
  return prices;
}

/** Probability of every selection of every market (market id -> selections in order). */
export function priceModel(model: MatchModel): Record<string, number[]> {
  return Object.fromEntries(MARKET_DEFS.map((def) => [def.id, priceOne(def, model)]));
}
