import { MATCH_CLOCK_SPEED, type DemoMatch } from 'contracts';

/** One market of a match: a stable key plus its selections (T47 markets drop in with no UI change). */
export type Market = DemoMatch['markets'][number];
export type Section = 'live' | 'today' | 'tomorrow' | 'upcoming';
export const SECTIONS: readonly Section[] = ['live', 'today', 'tomorrow', 'upcoming'];

/** A market card lays its selections out in 2 or 3 columns; a lone selection takes the full row. */
export function selectionColumns(count: number): 1 | 2 | 3 {
  if (count <= 1) return 1;
  if (count % 3 === 0) return 3;
  if (count % 2 === 0) return 2;
  return 3;
}

/** Next or previous index with wrap-around (the arrows of a match card). */
export function cycleIndex(index: number, step: number, length: number): number {
  if (length <= 1) return 0;
  return (((index + step) % length) + length) % length;
}

/** Families a card cycles through; the rest of the catalogue lives on the event page. */
const CARD_GROUPS: ReadonlySet<string> = new Set([
  'match_winner',
  'double_chance',
  'both_teams_to_score',
  'total_goals',
  'first_half_winner',
  'corners_1x2',
]);
const CARD_LINE = '2.5';

/** The markets a card can show: main ones that fit three odds buttons (2 or 3 selections). */
export function cardMarkets(match: DemoMatch): Market[] {
  return match.markets.filter(
    (m) =>
      m.selections.length >= 2 &&
      m.selections.length <= 3 &&
      CARD_GROUPS.has(m.group ?? m.market) &&
      (m.line === undefined || m.line === CARD_LINE),
  );
}

/** Kickoffs and day sections are shown in the Colombian time zone by default (owner, T47). */
export const DISPLAY_TIME_ZONE = 'America/Bogota';

const ZONED = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** Calendar fields of an instant in the display zone. */
function zoned(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = Object.fromEntries(ZONED.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  return {
    year: parts['year'] ?? 0,
    month: parts['month'] ?? 1,
    day: parts['day'] ?? 1,
    hour: parts['hour'] ?? 0,
    minute: parts['minute'] ?? 0,
  };
}

function dayNumber(date: Date): number {
  const { year, month, day } = zoned(date);
  return Math.floor(Date.UTC(year, month - 1, day) / 864e5);
}

/** Calendar day in the display zone, so "today" and "tomorrow" are Colombian days. */
export function sectionOf(match: DemoMatch, now: Date): Section {
  // A match at full time stays in the live list for its short window, with the final score (T67)
  if (match.isLive || match.phase === 'FT') return 'live';
  const diff = Math.round(dayNumber(new Date(match.startsAt)) - dayNumber(now));
  if (diff <= 0) return 'today';
  return diff === 1 ? 'tomorrow' : 'upcoming';
}

export function sectionCounts(matches: readonly DemoMatch[], now: Date): Record<Section, number> {
  const counts: Record<Section, number> = { live: 0, today: 0, tomorrow: 0, upcoming: 0 };
  // A finished match stays listed under Live for a while, but it is not counted as live (T171)
  for (const match of matches) if (match.phase !== 'FT') counts[sectionOf(match, now)] += 1;
  return counts;
}

/** A Live tab with fewer cards than this is not worth opening on (D936). */
const LIVE_MIN_CARDS = 3;

/**
 * The tab the list opens on: Live when it has a real crowd, otherwise the first upcoming section with
 * matches, so a Live tab thinned by a filter does not open nearly empty.
 */
export function defaultSection(
  visible: readonly Section[],
  counts: Record<Section, number>,
): Section {
  if (visible.includes('live') && counts.live >= LIVE_MIN_CARDS) return 'live';
  const upcoming = visible.find((s) => s !== 'live' && counts[s] > 0);
  return upcoming ?? visible.find((s) => counts[s] > 0) ?? visible[0] ?? 'live';
}

const pad = (n: number): string => String(n).padStart(2, '0');

const byKickoff = (a: DemoMatch, b: DemoMatch): number =>
  new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();

/** Groups by competition in first-seen order; matches without one go last under the empty name. */
export function groupByLeague(
  matches: readonly DemoMatch[],
): { league: string; matches: DemoMatch[] }[] {
  const groups = new Map<string, DemoMatch[]>();
  for (const match of matches) {
    const league = match.competition ?? '';
    groups.set(league, [...(groups.get(league) ?? []), match]);
  }
  const named = [...groups].filter(([league]) => league !== '');
  const unnamed = [...groups].filter(([league]) => league === '');
  return [...named, ...unnamed].map(([league, list]) => ({
    league,
    matches: list.toSorted(byKickoff),
  }));
}

function dayKey(iso: string): string {
  const { year, month, day } = zoned(new Date(iso));
  return `${String(year)}-${pad(month)}-${pad(day)}`;
}

/** One group per Bogota day, earliest first. */
export function groupByTime(
  matches: readonly DemoMatch[],
): { day: string; matches: DemoMatch[] }[] {
  const groups = new Map<string, DemoMatch[]>();
  for (const match of matches.toSorted(byKickoff)) {
    const day = dayKey(match.startsAt);
    groups.set(day, [...(groups.get(day) ?? []), match]);
  }
  return [...groups].map(([day, list]) => ({ day, matches: list }));
}

/** "18/12 · 14:30" in Bogota time, the format of the GANNAR card. */
export function formatKickoff(iso: string): string {
  const { day, month, hour, minute } = zoned(new Date(iso));
  return `${pad(day)}/${pad(month)} · ${pad(hour)}:${pad(minute)}`;
}

/** Period and `mm:ss` clock of a live match from its minute (the contract carries minutes, so seconds are 00). */
export function liveClock(minute: number): { period: 1 | 2; clock: string } {
  return { period: minute <= 45 ? 1 : 2, clock: `${pad(minute)}:00` };
}

export type ClockPhase = '1H' | 'HT' | '2H' | 'FT';
const HALF_SECONDS = 45 * 60;
const FULL_SECONDS = 90 * 60;

/** `mm:ss` of a number of match seconds. */
export function formatClock(seconds: number): string {
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

/**
 * The clock of a match `sinceMs` after its state arrived (measured by the browser, T100): the server's
 * `elapsedSeconds`, advanced at `MATCH_CLOCK_SPEED` while the match runs, never past the end of the half (the
 * next poll moves it on). Null before kickoff (T67).
 */
export function matchClock(
  match: DemoMatch,
  sinceMs: number,
): { phase: ClockPhase; text: string; seconds: number } | null {
  const live = match.live;
  const { phase } = match;
  if (live === undefined || phase === 'PRE') return null;
  const base = live.elapsedSeconds;
  const running = live.running && phase !== 'HT' && phase !== 'FT';
  // multiplied before dividing: 900 ms are exactly 3 match seconds, not 2.999…
  const moved = running ? (Math.max(0, sinceMs) * MATCH_CLOCK_SPEED) / 1000 : 0;
  const limit = phase === '1H' ? HALF_SECONDS : FULL_SECONDS;
  const seconds = Math.min(Math.floor(base + moved + 1e-6), Math.max(limit, base));
  const text = phase === 'HT' || phase === 'FT' ? phase : formatClock(seconds);
  return { phase, text, seconds };
}

/** Long local day name for a `YYYY-MM-DD` key, in the UI language. */
export function formatDay(key: string, locale: string): string {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, day),
  );
}

const FEATURED_MAX = 10;

/** Being played now: a match at full time is not, even while the feed still lists it as live (T106). */
export function isInPlay(match: DemoMatch): boolean {
  return match.isLive && match.phase !== 'FT';
}

/** Cards of the carousel: upcoming matches by kickoff first, live ones only when nothing else is left. */
export function featuredMatches(matches: readonly DemoMatch[]): DemoMatch[] {
  // A match at full time arrives as not live: it has no odds, so it is not featured (T111)
  const upcoming = matches
    .filter((match) => !match.isLive && match.phase !== 'FT')
    .toSorted(byKickoff);
  const live = matches.filter(isInPlay).toSorted(byKickoff);
  return [...upcoming, ...live].slice(0, FEATURED_MAX);
}

export interface ColumnOption {
  /** Unique market id inside the match (`total_goals_2_5`). */
  market: string;
  /** Market family key, translated (`total_goals`). */
  group: string;
  line: string | undefined;
}

/** The plain total-goals market of the current API is priced at 2.5; the T47 markets carry their own `line`. */
const PLAIN_TOTAL_LINE = '2.5';

/** The line of a line market (`2.5`), shown next to the selection and the market name. */
export function lineOf(market: { market: string; line?: string | undefined }): string | undefined {
  if (market.line !== undefined) return market.line;
  return market.market === 'total_goals' ? PLAIN_TOTAL_LINE : undefined;
}

/** Markets a row can show in a column (two or three buttons), once each, in catalogue order. */
export function columnOptions(matches: readonly DemoMatch[]): ColumnOption[] {
  const seen = new Map<string, ColumnOption>();
  for (const match of matches) {
    for (const market of cardMarkets(match)) {
      if (!seen.has(market.market)) {
        seen.set(market.market, {
          market: market.market,
          group: market.group ?? market.market,
          line: market.line,
        });
      }
    }
  }
  return [...seen.values()];
}

/** 1x2 and total goals at 2.5 (or the plain total); whatever exists when the catalogue lacks them. */
export function defaultColumns(options: readonly ColumnOption[]): [string, string] {
  const ids = options.map((option) => option.market);
  const first = ids.includes('match_winner') ? 'match_winner' : (ids[0] ?? '');
  const second =
    ['total_goals_2_5', 'total_goals'].find((id) => ids.includes(id)) ??
    ids.find((id) => id !== first) ??
    first;
  return [first, second];
}

export function marketOf(match: DemoMatch, id: string): Market | undefined {
  return match.markets.find((market) => market.market === id);
}

/** Starred items first; everything else keeps its order. */
export function sortFavorites<T>(
  items: readonly T[],
  favorites: ReadonlySet<string>,
  key: (item: T) => string,
): T[] {
  return [
    ...items.filter((item) => favorites.has(key(item))),
    ...items.filter((item) => !favorites.has(key(item))),
  ];
}
