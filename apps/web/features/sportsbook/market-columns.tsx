'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { useLabels } from './labels';
import { type ColumnOption } from './model';

/** Column widths shared by the dropdown bar and every match row, so each dropdown sits over its odds column. */
export const ROW_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_minmax(0,11.5rem)_2.5rem]';

function ColumnSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly ColumnOption[];
  onChange: (market: string) => void;
}): ReactElement {
  const labels = useLabels();
  return (
    <div className="relative">
      <select
        aria-label={label}
        value={value}
        className="h-10 w-full appearance-none truncate rounded-md border border-input-border bg-secondary pl-3 pr-9 text-center text-sm font-semibold text-foreground outline-none hover:bg-secondary-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        {options.map((option) => {
          return (
            <option key={option.market} value={option.market} className="bg-popover">
              {labels.short(option)}
            </option>
          );
        })}
      </select>
      <ChevronDown
        aria-hidden={true}
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2"
      />
    </div>
  );
}

/** The bar over the rows: two dropdowns choose the markets every row shows in its two odds columns. */
export function MarketColumns({
  options,
  columns,
  onChange,
}: {
  options: readonly ColumnOption[];
  columns: readonly [string, string];
  onChange: (index: 0 | 1, market: string) => void;
}): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <div className="rounded-xl bg-card p-3">
      <div className={`grid grid-cols-2 gap-x-3 ${ROW_COLUMNS} md:items-center`}>
        <div aria-hidden={true} className="max-md:hidden" />
        <ColumnSelect
          label={t('marketColumn1')}
          value={columns[0]}
          options={options}
          onChange={(market) => {
            onChange(0, market);
          }}
        />
        <ColumnSelect
          label={t('marketColumn2')}
          value={columns[1]}
          options={options}
          onChange={(market) => {
            onChange(1, market);
          }}
        />
        <div aria-hidden={true} className="max-md:hidden" />
      </div>
    </div>
  );
}
