'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import { Button } from 'ui';
import { DecisionDrawer } from './decision-drawer';
import { EMPTY_DRAFT, toFilters, type DecisionDraft } from './decisions-draft';
import { DecisionFiltersBar } from './decisions-filters';
import { DecisionsTable } from './decisions-table';
import { LoadMore, Loading, QueryError } from './query-state';
import { flatten, useDecisions } from './use-backoffice';

export function DecisionsPage(): ReactElement {
  const t = useTranslations();
  const [draft, setDraft] = useState<DecisionDraft>(EMPTY_DRAFT);
  const [openId, setOpenId] = useState<string | null>(null);
  const query = useDecisions(toFilters(draft));
  const decisions = flatten(query.data);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-extrabold">{t('backoffice.decisions.title')}</h1>
      <DecisionFiltersBar
        draft={draft}
        onChange={(patch) => {
          setDraft((current) => ({ ...current, ...patch }));
        }}
      />
      {query.isError ? (
        <QueryError
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.isPending ? (
        <Loading />
      ) : (
        <>
          <DecisionsTable
            label={t('backoffice.decisions.title')}
            decisions={decisions}
            renderAction={(row) => (
              <Button
                variant="outline"
                onClick={() => {
                  setOpenId(row.decisionId);
                }}
              >
                {t('backoffice.decisions.details')}
              </Button>
            )}
          />
          {decisions.length === 0 ? <p>{t('common.empty')}</p> : null}
          <LoadMore
            hasNextPage={query.hasNextPage}
            isFetching={query.isFetchingNextPage}
            label={t('backoffice.decisions.loadMore')}
            onClick={() => {
              void query.fetchNextPage();
            }}
          />
        </>
      )}
      <DecisionDrawer
        decisionId={openId}
        onClose={() => {
          setOpenId(null);
        }}
      />
    </section>
  );
}
