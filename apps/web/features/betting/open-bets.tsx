'use client';

import { Flag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { DEFAULT_LOCALE, formatMoneyForLocale, isLocale } from 'i18n';
import { Button } from 'ui';
import { marketText, selectionText } from '../sportsbook/labels';
import { useOpenBetsStore } from './open-bets-store';
import { groupKeyOf, type OpenBet } from './settle-match';
import { useFinishMatch } from './use-betting';

export function useMoney(): (amount: string, currency: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return (amount, currency) => formatMoneyForLocale(amount, currency, locale);
}

function FinishMatchButton({
  groupKey,
  onFinished,
}: {
  groupKey: string;
  onFinished: () => void;
}): ReactElement {
  const t = useTranslations();
  const finish = useFinishMatch(groupKey, onFinished);
  const label = groupKey.includes('+') ? 'player.finishMatches' : 'player.finishMatch';
  return (
    <Button
      className="mt-2"
      variant="secondary"
      disabled={finish.isPending}
      onClick={() => {
        finish.mutate();
      }}
    >
      <Flag aria-hidden={true} className="size-4" />
      {finish.isPending ? t('player.finishing') : t(label)}
    </Button>
  );
}

/** One open bet; an accumulator lists its legs (D949). */
function OpenBetLine({ bet, currency }: { bet: OpenBet; currency: string }): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const [first] = bet.selections;
  const combo = bet.selections.length > 1;
  const selections = combo
    ? t('myBets.accumulator', { count: bet.selections.length })
    : first === undefined
      ? ''
      : selectionText(t, first.market, first.label);
  return (
    <li>
      {t('player.betLine', { stake: money(bet.stake, currency), selections })}
      {combo ? (
        <ul className="pl-3 text-xs text-muted-foreground">
          {bet.selections.map((leg) => (
            <li key={leg.eventId}>
              {leg.eventName ?? leg.eventId} · {marketText(t, leg.market)} ·{' '}
              {selectionText(t, leg.market, leg.label)}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * Open bets of this browser, grouped by the matches they wait for; finishing them settles the group's
 * tickets (spec 004).
 */
export function OpenBets({
  currency,
  onFinished,
}: {
  currency: string;
  onFinished: () => void;
}): ReactElement {
  const t = useTranslations();
  const bets = useOpenBetsStore((state) => state.bets);
  const groups = [...new Set(bets.map(groupKeyOf))];
  return (
    <section aria-labelledby="open-bets-title">
      <h2 id="open-bets-title" className="text-base font-bold">
        {t('player.openBets')}
      </h2>
      {bets.length === 0 ? (
        <p className="text-muted-foreground">{t('player.noOpenBets')}</p>
      ) : (
        groups.map((groupKey) => {
          const ofGroup = bets.filter((bet) => groupKeyOf(bet) === groupKey);
          return (
            <div key={groupKey} className="mt-2">
              {ofGroup[0]?.matchName === undefined ? null : (
                <p className="text-xs text-muted-foreground">{ofGroup[0].matchName}</p>
              )}
              <ul className="space-y-1 text-sm">
                {ofGroup.map((bet) => (
                  <OpenBetLine key={bet.reserveId} bet={bet} currency={currency} />
                ))}
              </ul>
              <FinishMatchButton groupKey={groupKey} onFinished={onFinished} />
            </div>
          );
        })
      )}
    </section>
  );
}
