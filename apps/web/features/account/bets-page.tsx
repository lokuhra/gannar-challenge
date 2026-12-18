'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Card, CardBody } from 'ui';
import { useSessionPlayer } from '../betting/use-betting';
import { BetList } from './bet-list';
import { useBets } from './use-account';

const PAGE_SIZE = 20;

/** `/bets`: the latest bets of this browser's demo player. */
export function BetsPage(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const bets = useBets(PAGE_SIZE, session.data != null);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">{t('myBets.title')}</h1>
        <p className="text-muted-foreground">{t('myBets.hint')}</p>
      </div>
      <Card>
        <CardBody>
          {bets.isError ? (
            <p role="alert">{t('account.betsError')}</p>
          ) : bets.data === undefined ? (
            <p>{t('common.loading')}</p>
          ) : bets.data.length === 0 ? (
            <p className="text-muted-foreground">{t('account.noBets')}</p>
          ) : (
            <BetList bets={bets.data} />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
