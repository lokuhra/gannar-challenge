'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { useLabels } from './labels';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from 'ui';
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
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        // .gnr-input is unlayered, so its height, padding and size need the important modifier to give way
        className="h-10! w-full justify-center gap-2 border-input-border! bg-secondary px-3! py-0! text-center text-sm! font-semibold text-foreground hover:bg-secondary-hover focus-visible:border-input-border data-[state=open]:border-primary! data-[state=open]:text-brand-300"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 border-input-border bg-secondary">
        {options.map((option) => (
          <SelectItem
            key={option.market}
            value={option.market}
            className="py-2 text-sm font-semibold data-[highlighted]:bg-secondary-hover data-[state=checked]:text-brand-100"
          >
            {labels.short(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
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
