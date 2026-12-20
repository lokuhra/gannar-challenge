'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { DemoBet } from 'contracts';
import { cn } from 'ui';
import { useOddsText } from '../betting/format-odds';
import { marketText, selectionText } from '../sportsbook/labels';
import { useFixtureNames } from './use-fixture-names';
import { useMoney } from './use-account';

/** Result colour comes with a text label: never colour alone. */
const RESULT_CLASS = {
  WON: 'text-success',
  LOST: 'text-destructive-text',
  VOID: 'text-muted-foreground',
};

/** The legs of an accumulator (D949). A selection id is `market.label`. */
function Legs({ selections, createdAt }: Pick<DemoBet, 'selections' | 'createdAt'>): ReactElement {
  const t = useTranslations();
  const oddsText = useOddsText();
  const names = useFixtureNames(
    selections.map(({ eventId }) => eventId),
    createdAt,
  );
  return (
    <ul className="my-1 space-y-0.5 text-xs text-muted-foreground">
      {selections.map(({ eventId, market, selectionId = '', odds }) => {
        const label = selectionId.startsWith(`${market}.`)
          ? selectionId.slice(market.length + 1)
          : selectionId;
        return (
          <li key={eventId}>
            {names.get(eventId) ?? eventId} · {marketText(t, market)}
            {label === '' ? '' : ` · ${selectionText(t, market, label)}`} · {oddsText(odds)}
          </li>
        );
      })}
    </ul>
  );
}

/** One line per bet: stake, state and, once settled, the result and payout. Newest first. */
export function BetList({
  bets,
  dense = false,
}: {
  bets: readonly DemoBet[];
  dense?: boolean;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  return (
    <ul className="divide-y divide-border">
      {bets.map((bet) => {
        const market = bet.selections[0]?.market ?? '';
        const combo = bet.selections.length > 1;
        const single = market === '' ? '' : marketText(t, market);
        return (
          <li
            key={bet.reserveId}
            className={cn('flex items-center justify-between gap-3', dense ? 'py-2' : 'py-3')}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {combo ? t('myBets.accumulator', { count: bet.selections.length }) : single}
              </p>
              {combo ? <Legs selections={bet.selections} createdAt={bet.createdAt} /> : null}
              <p className="text-xs text-muted-foreground">
                {t('myBets.stake')} {money(bet.stake, bet.currency)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold">
                {bet.settleResult === null ? (
                  t(`betState.${bet.state}`)
                ) : (
                  <span className={RESULT_CLASS[bet.settleResult]}>
                    {t(`settleResult.${bet.settleResult}`)}
                  </span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {bet.payout === null
                  ? `${t('myBets.potential')} ${money(bet.potentialPayout, bet.currency)}`
                  : `${t('myBets.payout')} ${money(bet.payout, bet.currency)}`}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
