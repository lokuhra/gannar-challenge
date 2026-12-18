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

/** The markets a card can show: it has three odds buttons, so 2 or 3 selections. */
export function cardMarkets(match: DemoMatch): Market[] {
  return match.markets.filter((m) => m.selections.length >= 2 && m.selections.length <= 3);
}

function dayNumber(date: Date): number {
  return Math.floor(
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 864e5,
  );
}

/** Local calendar day, so "today" and "tomorrow" follow the player's clock. */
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
  const date = new Date(iso);
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** One group per local day, earliest first. */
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

/** "18/12 · 14:30" in the player's local time, the format of the GANNAR card. */
export function formatKickoff(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} · ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Long local day name for a `YYYY-MM-DD` key, in the UI language. */
export function formatDay(key: string, locale: string): string {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(year, month - 1, day),
  );
}
