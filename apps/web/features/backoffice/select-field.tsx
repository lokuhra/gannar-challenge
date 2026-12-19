'use client';

import { useId, type ReactElement } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from 'ui';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/** Radix Select items cannot have an empty value, so "no filter" travels as this word and maps back to ''. */
const EMPTY = '__empty__';

/** Radix select with a visible label (T53a): keyboard and screen-reader friendly, styled like the front's. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}): ReactElement {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <Select
        value={value === '' ? EMPTY : value}
        onValueChange={(next) => {
          onChange((next === EMPTY ? '' : next) as T);
        }}
      >
        <SelectTrigger id={id} className="flex min-w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value === '' ? EMPTY : option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
