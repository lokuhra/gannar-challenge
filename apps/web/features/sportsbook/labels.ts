'use client';

import { useTranslations } from 'next-intl';
import { MARKET_KEYS, SELECTION_KEYS } from 'i18n';
import type { DemoMatch } from 'contracts';
import { lineOf } from './model';

/** What the names need of a market: its id, family and line. */
interface Named {
  market: string;
  group?: string | undefined;
  line?: string | undefined;
}

type Translate = ReturnType<typeof useTranslations>;

/** `correct_score` -> `Correct score`: how a key the catalogue does not know yet is shown. */
export function humanize(key: string): string {
  const text = key.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Stable keys from the API are translated; an unknown one is shown readable, never as a raw id. */
export function keyLabel(t: Translate, namespace: 'market' | 'selection', key: string): string {
  const known: readonly string[] = namespace === 'market' ? MARKET_KEYS : SELECTION_KEYS;
  return known.includes(key) ? t(`${namespace}.${key}`) : humanize(key);
}

const COMBINED: Record<string, readonly ['home' | 'draw' | 'away', 'home' | 'draw' | 'away']> = {
  home_or_draw: ['home', 'draw'],
  home_or_away: ['home', 'away'],
  draw_or_away: ['draw', 'away'],
};

export interface Labels {
  market: (key: string) => string;
  /** Market name with its line (`Total goals 2.5`), the title the list columns and cards use. */
  title: (market: Named) => string;
  /** The short name where room is tight (`1X2`), else the same as `title`. */
  short: (market: Named) => string;
  /** `Country - League` in the UI language; the league alone when the country is unknown or already named. */
  league: (competition: string, countryCode?: string) => string;
  /** Selection text with the team names in place of home / away, like the GANNAR buttons. */
  selection: (
    match: Pick<DemoMatch, 'homeTeam' | 'awayTeam'>,
    label: string,
    line?: string,
  ) => string;
}

export function useLabels(): Labels {
  const t = useTranslations();
  const side = (match: Pick<DemoMatch, 'homeTeam' | 'awayTeam'>, key: string): string =>
    key === 'home'
      ? match.homeTeam
      : key === 'away'
        ? match.awayTeam
        : keyLabel(t, 'selection', key);
  const title = (market: Named): string => {
    const name = keyLabel(t, 'market', market.group ?? market.market);
    const line = lineOf(market);
    return line === undefined ? name : `${name} ${line}`;
  };
  return {
    market: (key) => keyLabel(t, 'market', key),
    title,
    short: (market) =>
      market.market === 'match_winner' ? t('sportsbook.shortMarket.match_winner') : title(market),
    league: (competition, countryCode) => {
      const key = countryCode?.toUpperCase();
      if (key === undefined || !t.has(`sportsbook.country.${key}`) || competition.includes(' - ')) {
        return competition;
      }
      return `${t(`sportsbook.country.${key}`)} - ${competition}`;
    },
    selection: (match, label, line) => {
      const pair = COMBINED[label];
      if (line !== undefined && (label === 'over' || label === 'under')) {
        return `${side(match, label)} ${line}`;
      }
      return pair
        ? t('sportsbook.or', { a: side(match, pair[0]), b: side(match, pair[1]) })
        : side(match, label);
    },
  };
}
