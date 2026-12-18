import type { DemoMatch } from 'contracts';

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
  if (match.isLive) return 'live';
  const diff = Math.round(dayNumber(new Date(match.startsAt)) - dayNumber(now));
  if (diff <= 0) return 'today';
  return diff === 1 ? 'tomorrow' : 'upcoming';
}

export function sectionCounts(matches: readonly DemoMatch[], now: Date): Record<Section, number> {
  const counts: Record<Section, number> = { live: 0, today: 0, tomorrow: 0, upcoming: 0 };
  for (const match of matches) counts[sectionOf(match, now)] += 1;
  return counts;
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

/** Long local day name for a `YYYY-MM-DD` key, in the UI language. */
export function formatDay(key: string, locale: string): string {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, day),
  );
}
