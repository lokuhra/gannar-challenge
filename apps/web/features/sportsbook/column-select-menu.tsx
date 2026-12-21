'use client';

import type { ReactElement } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from 'ui';
import { useLabels } from './labels';
import type { ColumnSelectProps } from './market-columns';

/** One market dropdown, open or closed (T182: loaded when the user reaches for it). */
export function ColumnSelectMenu({
  label,
  value,
  options,
  onChange,
  open,
  onOpenChange,
  className,
}: ColumnSelectProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className: string;
}): ReactElement {
  const labels = useLabels();
  return (
    <Select value={value} onValueChange={onChange} open={open} onOpenChange={onOpenChange}>
      <SelectTrigger aria-label={label} className={className}>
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
