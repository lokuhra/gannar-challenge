// Spec 004 CA-1 (keys part): the three locales have identical keys and cover every contract code.
import {
  BET_STATES,
  DECISIONS,
  DEMO_PROFILES,
  MARKET_DEFS,
  ERROR_CODES,
  OPERATOR_ROLES,
  REASON_CODES,
  RISK_LEVELS,
  RULE_CHANGE_KINDS,
  SETTLE_RESULTS,
  SIGNAL_CODES,
} from 'contracts';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, getMessages, LOCALES, MARKET_KEYS, SELECTION_KEYS } from '../src';

function leafKeys(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix];
  if (typeof value !== 'object' || value === null) return [`${prefix}!invalid`];
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

const en = getMessages('en');

describe('locales', () => {
  it('are en, es, pt with en as default', () => {
    expect(LOCALES).toEqual(['en', 'es', 'pt']);
    expect(DEFAULT_LOCALE).toBe('en');
  });

  it.each(LOCALES)('%s has only string leaves and is not empty', (locale) => {
    const keys = leafKeys(getMessages(locale));
    expect(keys.length).toBeGreaterThan(50);
    expect(keys.filter((key) => key.endsWith('!invalid'))).toEqual([]);
  });

  it.each(LOCALES.filter((locale) => locale !== 'en'))(
    '%s has exactly the keys of en',
    (locale) => {
      const enKeys = leafKeys(en).sort();
      const keys = leafKeys(getMessages(locale)).sort();
      expect(keys.filter((key) => !enKeys.includes(key))).toEqual([]);
      expect(enKeys.filter((key) => !keys.includes(key))).toEqual([]);
    },
  );

  it.each(LOCALES)('%s has no empty strings', (locale) => {
    expect(JSON.stringify(getMessages(locale))).not.toContain('""');
  });
});

describe('contract coverage', () => {
  const groups: Record<string, readonly string[]> = {
    reason: REASON_CODES,
    signal: SIGNAL_CODES,
    error: ERROR_CODES,
    riskLevel: RISK_LEVELS,
    market: MARKET_KEYS,
    selection: SELECTION_KEYS,
    betState: BET_STATES,
    decision: DECISIONS,
    settleResult: SETTLE_RESULTS,
    profile: DEMO_PROFILES,
    role: OPERATOR_ROLES,
    ruleChange: RULE_CHANGE_KINDS,
  };

  it.each(Object.entries(groups))('every %s code has a message in every locale', (group, codes) => {
    expect(codes.length).toBeGreaterThan(0);
    for (const locale of LOCALES) {
      const messages = getMessages(locale) as Record<string, Record<string, unknown>>;
      for (const code of codes) {
        expect(typeof messages[group]?.[code], `${locale}.${group}.${code}`).toBe('string');
      }
    }
  });

  it('has no message for a code the contract does not know (no stale keys)', () => {
    for (const [group, codes] of Object.entries(groups)) {
      const messages = en as Record<string, Record<string, unknown>>;
      expect(Object.keys(messages[group] ?? {}).sort(), group).toEqual([...codes].sort());
    }
  });
});

describe('ICU plurals', () => {
  it.each([
    ['en', 0, '0 selections'],
    ['en', 1, '1 selection'],
    ['en', 3, '3 selections'],
    ['es', 1, '1 selección'],
    ['es', 3, '3 selecciones'],
    ['pt', 1, '1 seleção'],
    ['pt', 3, '3 seleções'],
  ] as const)('slip.selectionCount in %s for %i', (locale, count, expected) => {
    const t = createTranslator({ locale, messages: getMessages(locale) }) as unknown as (
      key: string,
      values: Record<string, number>,
    ) => string;
    expect(t('slip.selectionCount', { count })).toBe(expected);
  });
});

describe('T47 markets', () => {
  it('translates every market family and every selection label of the contract catalogue', () => {
    for (const def of MARKET_DEFS) {
      expect(MARKET_KEYS, def.group).toContain(def.group);
    }
    const numeric =
      /^(\d+|\d+_\d+|home_by_\d(_plus)?|away_by_\d(_plus)?|(home|draw|away)_(home|draw|away))$/;
    for (const def of MARKET_DEFS) {
      for (const label of def.selections) {
        if (!numeric.test(label)) expect(SELECTION_KEYS, `${def.id} ${label}`).toContain(label);
      }
    }
  });
});
