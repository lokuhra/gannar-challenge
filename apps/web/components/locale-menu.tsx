'use client';

import { useTranslations } from 'next-intl';
import type { ButtonHTMLAttributes, ReactElement } from 'react';
import { LOCALES, type Locale } from 'i18n';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from 'ui';
import { Flag } from './flags';
import { useOpenedByKeyboard } from './use-deferred';

/** The language menu itself, loaded when the user reaches for the language button (T182). */
export function LocaleMenu({
  open,
  onOpenChange,
  trigger,
  byKeyboard,
  current,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ButtonHTMLAttributes<HTMLButtonElement>;
  byKeyboard: boolean;
  current: Locale;
  onPick: (value: string) => void;
}): ReactElement {
  useOpenedByKeyboard(byKeyboard);
  const t = useTranslations('locale');
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger {...trigger} />
      <DropdownMenuContent aria-label={t('label')}>
        <DropdownMenuRadioGroup value={current} onValueChange={onPick}>
          {LOCALES.map((locale) => (
            <DropdownMenuRadioItem key={locale} value={locale}>
              <Flag locale={locale} />
              {t(locale)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
