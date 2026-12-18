import { MARKET_DEFS } from 'contracts';
import { getMessages, LOCALES } from 'i18n';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { marketText, selectionText } from '../features/sportsbook/labels';

const names = { homeTeam: 'Real Costa', awayTeam: 'Racing Valle' };
type Translate = Parameters<typeof marketText>[0];
function translator(locale: 'en' | 'es' | 'pt'): Translate {
  const t: unknown = createTranslator({ locale, messages: getMessages(locale) });
  return t as Translate;
}
const en = translator('en');

describe('T47 labels carry the line', () => {
  it('writes the line in the over/under labels, in all three languages', () => {
    expect(selectionText(en, 'total_goals_2_5', 'over', names)).toBe('Over 2.5');
    expect(selectionText(en, 'total_goals_2_5', 'under', names)).toBe('Under 2.5');
    expect(selectionText(translator('es'), 'total_goals_0_5', 'over', names)).toBe('Más de 0.5');
    expect(selectionText(translator('pt'), 'home_total_goals_1_5', 'under', names)).toBe(
      'Menos de 1.5',
    );
    expect(marketText(en, 'total_goals_3_5', names)).toBe('Total goals 3.5');
    expect(marketText(en, 'home_total_goals_1_5', names)).toBe('Real Costa total goals 1.5');
  });

  it('writes handicap lines on the teams, the opposite sign on the away side', () => {
    expect(selectionText(en, 'handicap_3way_m1', 'home', names)).toBe('Real Costa (-1)');
    expect(selectionText(en, 'handicap_3way_m1', 'away', names)).toBe('Racing Valle (+1)');
    expect(selectionText(en, 'handicap_3way_m1', 'draw', names)).toBe('Draw');
    expect(marketText(en, 'handicap_3way_p2', names)).toBe('3-way handicap Real Costa +2');
  });

  it('writes scores, margins, goals and half time / full time readably', () => {
    expect(selectionText(en, 'correct_score', '2_1', names)).toBe('2:1');
    expect(selectionText(en, 'correct_score', 'other', names)).toBe('Any other score');
    expect(selectionText(en, 'exact_goals', '6_plus', names)).toBe('6+');
    expect(selectionText(en, 'exact_goals', '3', names)).toBe('3');
    expect(selectionText(en, 'winning_margin', 'home_by_2', names)).toBe('Real Costa by 2');
    expect(selectionText(en, 'winning_margin', 'away_by_3_plus', names)).toBe('Racing Valle by 3+');
    expect(selectionText(en, 'half_time_full_time', 'draw_home', names)).toBe('Draw / Real Costa');
    expect(marketText(en, 'interval_result_15_30', names)).toBe('Result 15-30 min');
    expect(marketText(en, 'result_at_minute_70', names)).toBe('Result at minute 70');
  });

  it('translates every market and selection of the catalogue in every locale without raw keys', () => {
    for (const locale of LOCALES) {
      const t = translator(locale);
      for (const def of MARKET_DEFS) {
        const title = marketText(t, def.id, names);
        expect(title, `${locale} ${def.id}`).not.toMatch(/_|market\./);
        for (const label of def.selections) {
          const text = selectionText(t, def.id, label, names);
          expect(text, `${locale} ${def.id} ${label}`).not.toMatch(
            /selection\.|sportsbook\.|undefined/,
          );
          expect(text.trim()).not.toBe('');
        }
      }
    }
  });
});
