'use client';

import { ChevronDown, Globe } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { DEFAULT_LOCALE, LOCALES, isLocale, type Locale } from 'i18n';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  cn,
} from 'ui';
import { Flag } from './flags';

const BOX =
  'inline-flex h-12 items-center justify-center gap-1.5 rounded-lg bg-box px-2.5 text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

/**
 * Language picker with flags. The closed trigger is the current flag (its accessible name is the
 * language name); the menu lists flag + name with the current one checked. The choice is stored in a
 * cookie by `/api/locale` and the page refreshes. `row` is the wide variant of the side menu.
 */
export function LocaleSwitcher({ row = false }: { row?: boolean }): ReactElement {
  const t = useTranslations('locale');
  const menu = useTranslations('menu');
  const raw = useLocale();
  const current: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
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
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={row ? `${menu('language')}: ${t(current)}` : t(current)}
        className={cn(
          BOX,
          row && 'h-11 w-full justify-start gap-2 whitespace-nowrap bg-transparent px-2.5',
        )}
      >
        {row ? <Globe aria-hidden={true} className="size-5" /> : null}
        {row ? (
          <span className="flex-1 text-left text-[13px] font-semibold">
            {menu('language')}: {t(current)}
          </span>
        ) : null}
        <Flag locale={current} />
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={t('label')}>
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) => {
            void changeLocale(value);
          }}
        >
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
