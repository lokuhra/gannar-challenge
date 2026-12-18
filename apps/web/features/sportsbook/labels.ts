'use client';

import { useTranslations } from 'next-intl';
import { MARKET_KEYS, SELECTION_KEYS } from 'i18n';
import type { DemoMatch } from 'contracts';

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
  /** Selection text with the team names in place of home / away, like the GANNAR buttons. */
  selection: (match: Pick<DemoMatch, 'homeTeam' | 'awayTeam'>, label: string) => string;
}

export function useLabels(): Labels {
  const t = useTranslations();
  const side = (match: Pick<DemoMatch, 'homeTeam' | 'awayTeam'>, key: string): string =>
    key === 'home'
      ? match.homeTeam
      : key === 'away'
        ? match.awayTeam
        : keyLabel(t, 'selection', key);
  return {
    market: (key) => keyLabel(t, 'market', key),
    selection: (match, label) => {
      const pair = COMBINED[label];
      return pair
        ? t('sportsbook.or', { a: side(match, pair[0]), b: side(match, pair[1]) })
        : side(match, label);
    },
  };
}
