'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { LOCALES, isLocale } from 'i18n';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from 'ui';

/** Language picker; the choice is stored in a cookie by `/api/locale` and the page refreshes. */
export function LocaleSwitcher(): ReactElement {
  const t = useTranslations('locale');
  const currentLocale = useLocale();
  const router = useRouter();

  async function changeLocale(value: string): Promise<void> {
    if (!isLocale(value)) return;
    await fetch('/api/locale', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locale: value }),
    });
    router.refresh();
  }

  return (
    <Select
      value={currentLocale}
      onValueChange={(value) => {
        void changeLocale(value);
      }}
    >
      <SelectTrigger aria-label={t('label')} className="w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LOCALES.map((locale) => (
          <SelectItem key={locale} value={locale}>
            {t(locale)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
