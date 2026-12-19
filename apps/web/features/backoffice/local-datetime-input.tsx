'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import { Input } from 'ui';
import type { Locale } from 'i18n';
import { formatLocalDateTime, parseLocalDateTime } from './local-datetime';

/**
 * Date-time text field that reads and shows the date in the UI language (dd/mm/yyyy in es and pt).
 * `value` and `onChange` stay `YYYY-MM-DDTHH:mm`, so the filter and the ISO sent to the API do not change.
 * A plain text field keeps keyboard use and screen readers simple; text that is not a date is flagged.
 */
export function LocalDateTimeInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  const locale = useLocale() as Locale;
  const t = useTranslations('backoffice.decisions');
  const [text, setText] = useState(() => formatLocalDateTime(value, locale));
  const [invalid, setInvalid] = useState(false);
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={16}
      placeholder={t('dateHint')}
      aria-invalid={invalid}
      aria-description={t('dateHint')}
      value={text}
      onChange={(event) => {
        const typed = event.target.value;
        setText(typed);
        if (typed.trim() === '') {
          setInvalid(false);
          onChange('');
          return;
        }
        const parsed = parseLocalDateTime(typed, locale);
        if (parsed !== undefined) {
          setInvalid(false);
          onChange(parsed);
        } else {
          onChange('');
        }
      }}
      onBlur={() => {
        const parsed = parseLocalDateTime(text, locale);
        if (text.trim() === '') setInvalid(false);
        else if (parsed === undefined) setInvalid(true);
        else setText(formatLocalDateTime(parsed, locale));
      }}
    />
  );
}
