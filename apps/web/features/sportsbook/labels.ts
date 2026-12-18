'use client';

import { useTranslations } from 'next-intl';
import { MARKET_KEYS, SELECTION_KEYS } from 'i18n';
import { marketDef, type DemoMatch } from 'contracts';

type Translate = ReturnType<typeof useTranslations>;
type Names = Pick<DemoMatch, 'homeTeam' | 'awayTeam'>;

/** `correct_score` -> `Correct score`: how a key the catalogue does not know yet is shown. */
export function humanize(key: string): string {
  const text = key.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Values = Record<string, string>;

/** Stable keys from the API are translated; an unknown one is shown readable, never as a raw id. */
export function keyLabel(
  t: Translate,
  namespace: 'market' | 'selection',
  key: string,
  values: Values = {},
): string {
  const known: readonly string[] = namespace === 'market' ? MARKET_KEYS : SELECTION_KEYS;
  return known.includes(key) ? t(`${namespace}.${key}`, values) : humanize(key);
}

/** Title of a market from its id: the family translated, with the line (and team names) in it. */
export function marketText(t: Translate, marketId: string, names?: Names): string {
  const def = marketDef(marketId);
  return keyLabel(t, 'market', def?.group ?? marketId, {
    line: def?.line ?? '',
    home: names?.homeTeam ?? t('selection.home'),
    away: names?.awayTeam ?? t('selection.away'),
  });
}

const COMBINED: Record<string, readonly [string, string]> = {
  home_or_draw: ['home', 'draw'],
  home_or_away: ['home', 'away'],
  draw_or_away: ['draw', 'away'],
};
const MARGIN = /^(home|away)_by_(\d)(_plus)?$/;
const HANDICAPS = new Set(['handicap_3way', 'corners_handicap_3way']);

/** `-1` -> `+1`, `+2` -> `-2`: the line the away side plays with. */
function opposite(line: string): string {
  const n = -Number(line);
  return n > 0 ? `+${String(n)}` : String(n);
}

/**
 * Text of one selection from its market id and stable label: team names in place of home / away,
 * the line on over/under and handicaps (owner review of T48: "Over 2.5", not "Over").
 */
export function selectionText(
  t: Translate,
  marketId: string,
  label: string,
  names?: Names,
): string {
  const def = marketDef(marketId);
  const line = def?.line ?? '';
  const team = (side: string): string =>
    side === 'home'
      ? (names?.homeTeam ?? t('selection.home'))
      : side === 'away'
        ? (names?.awayTeam ?? t('selection.away'))
        : keyLabel(t, 'selection', side);
  if (def !== undefined && HANDICAPS.has(def.group) && label !== 'draw') {
    const shown = label === 'home' ? line : opposite(line);
    return t('sportsbook.handicapTeam', { team: team(label), line: shown });
  }
  const margin = MARGIN.exec(label);
  if (margin) {
    const [, side = '', size = '', plus] = margin;
    return t(plus ? 'sportsbook.byMarginPlus' : 'sportsbook.byMargin', {
      team: team(side),
      n: size,
    });
  }
  const pair = COMBINED[label];
  if (pair) return t('sportsbook.or', { a: team(pair[0]), b: team(pair[1]) });
  if (def?.group === 'half_time_full_time') {
    const [a = '', b = ''] = label.split('_');
    return t('sportsbook.pair', { a: team(a), b: team(b) });
  }
  if (def?.group === 'correct_score' && label !== 'other') return label.replace('_', ':');
  if (/^\d+$/.test(label)) return label;
  return label === 'home' || label === 'away'
    ? team(label)
    : keyLabel(t, 'selection', label, { line });
}

export interface Labels {
  /** Market title from the market id (the line is part of it). */
  market: (marketId: string, names?: Names) => string;
  /** Market name with its line (`Total goals 2.5`), the title the list columns and cards use. */
  title: (market: { market: string }) => string;
  /** The short name where room is tight (`1X2`), else the same as `title`. */
  short: (market: { market: string }) => string;
  /** `Country - League` in the UI language; the league alone when the country is unknown or already named. */
  league: (competition: string, countryCode?: string) => string;
  /** Selection text with team names, the line and handicaps, like the GANNAR buttons. */
  selection: (match: Names, marketId: string, label: string) => string;
}

export function useLabels(): Labels {
  const t = useTranslations();
  return {
    market: (marketId, names) => marketText(t, marketId, names),
    title: (market) => marketText(t, market.market),
    short: (market) =>
      market.market === 'match_winner'
        ? t('sportsbook.shortMarket.match_winner')
        : marketText(t, market.market),
    league: (competition, countryCode) => {
      const key = countryCode?.toUpperCase();
      if (key === undefined || !t.has(`sportsbook.country.${key}`) || competition.includes(' - ')) {
        return competition;
      }
      return `${t(`sportsbook.country.${key}`)} - ${competition}`;
    },
    selection: (match, marketId, label) => selectionText(t, marketId, label, match),
  };
}
