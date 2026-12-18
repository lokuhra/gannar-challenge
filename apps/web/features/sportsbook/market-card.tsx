'use client';

import { Minus, Plus, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { useLabels } from './labels';
import { selectionColumns, type Market } from './model';
import { OddsButton } from './odds-button';

const COLUMNS = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
} as const;

/** One market as a collapsible card: star, title, minus; selections as wide buttons in 2 or 3 columns. */
export function MarketCard({ match, market }: { match: DemoMatch; market: Market }): ReactElement {
  const t = useTranslations('sportsbook');
  const labels = useLabels();
  const [open, setOpen] = useState(true);
  const id = useId();
  const title = labels.market(market.market, match);
  const columns = selectionColumns(market.selections.length);
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl bg-card p-3">
      <div className="mb-2 flex items-center gap-2">
        <Star aria-hidden={true} className="size-4 shrink-0 text-foreground-alt" />
        <h2 id={`${id}-title`} className="flex-1 truncate text-sm font-bold">
          {title}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          aria-label={open ? t('collapse') : t('expand')}
          className="grid size-7 place-items-center rounded-md text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
          onClick={() => {
            setOpen((value) => !value);
          }}
        >
          {open ? (
            <Minus aria-hidden={true} className="size-4" />
          ) : (
            <Plus aria-hidden={true} className="size-4" />
          )}
        </button>
      </div>
      {open ? (
        <ul id={`${id}-body`} data-columns={columns} className={`grid gap-2 ${COLUMNS[columns]}`}>
          {market.selections.map((selection) => (
            <li key={selection.selectionId} className="contents">
              <OddsButton match={match} market={market} selection={selection} variant="wide" />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
