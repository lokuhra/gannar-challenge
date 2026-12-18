'use client';

import type { ReactElement } from 'react';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/** Native select with a visible label: keyboard and screen-reader friendly by default. */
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
  return (
    <label className="space-y-1">
      <span className="block text-sm font-semibold">{label}</span>
      <select
        className="gnr-input"
        value={value}
        onChange={(event) => {
          onChange(event.target.value as T);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
