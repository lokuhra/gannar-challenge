'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Card, CardBody } from 'ui';
import { PageLoader } from '../../components/page-loader';
import { useSessionPlayer } from '../betting/use-betting';
import { LoginLink } from '../player-auth/login-link';
import { BetList } from './bet-list';
import { useBets } from './use-account';

const PAGE_SIZE = 20;

/** `/bets`: the latest bets of this browser's demo player. */
export function BetsPage(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const bets = useBets(PAGE_SIZE, session.data != null);
  // A visitor has no bets to wait for (the query never runs), so only a session that may exist blocks the page
  const loading = session.data !== null && !bets.isError && bets.data === undefined;
  if (loading) return <PageLoader first={bets.errorUpdateCount === 0} />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">{t('myBets.title')}</h1>
        <p className="text-muted-foreground">{t('myBets.hint')}</p>
      </div>
      <Card>
        <CardBody>
          {session.data === null ? (
            <div className="flex flex-col items-start gap-3">
              <p>{t('account.betsLogin')}</p>
              <LoginLink />
            </div>
          ) : bets.isError ? (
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
