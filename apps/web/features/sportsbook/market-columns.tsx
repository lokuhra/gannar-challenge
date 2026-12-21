'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactElement } from 'react';
import { cn, SELECT_TRIGGER_CLASS } from 'ui';
import { useDeferredControl } from '../../components/use-deferred';
import { useLabels } from './labels';
import { type ColumnOption } from './model';
import type * as Menu from './column-select-menu';

/** Column widths shared by the dropdown bar and every match row, so each dropdown sits over its odds column. */
export const ROW_COLUMNS = 'md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_minmax(0,11.5rem)_2.5rem]';

const loadSelect = (): Promise<typeof Menu> => import('./column-select-menu');

// .gnr-input is unlayered, so its height, padding and size need the important modifier to give way
const TRIGGER =
  'h-10! w-full justify-center gap-2 border-input-border! bg-secondary px-3! py-0! text-center text-sm! font-semibold text-foreground hover:border-primary! focus-visible:border-input-border data-[state=open]:border-primary! data-[state=open]:text-brand-300';

export interface ColumnSelectProps {
  label: string;
  value: string;
  options: readonly ColumnOption[];
  onChange: (market: string) => void;
}

/** A closed market dropdown; the Radix select behind it loads when the user reaches for it (T182). */
function ColumnSelect(props: ColumnSelectProps): ReactElement {
  const labels = useLabels();
  // Like Radix's closed trigger, it names the list it will open
  const listId = useId();
  const { module, open, setOpen, closed } = useDeferredControl(loadSelect, [
    'ArrowDown',
    'ArrowUp',
    'Enter',
    ' ',
  ]);
  if (module !== null) {
    const { ColumnSelectMenu } = module;
    return <ColumnSelectMenu {...props} open={open} onOpenChange={setOpen} className={TRIGGER} />;
  }
  const chosen = props.options.find((option) => option.market === props.value);
  return (
    <button
      role="combobox"
      aria-expanded={false}
      aria-controls={listId}
      aria-label={props.label}
      aria-autocomplete="none"
      className={cn(SELECT_TRIGGER_CLASS, TRIGGER)}
      {...closed}
    >
      <span className="pointer-events-none">{chosen ? labels.short(chosen) : null}</span>
      <ChevronDown aria-hidden={true} className="size-4 shrink-0" />
    </button>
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
