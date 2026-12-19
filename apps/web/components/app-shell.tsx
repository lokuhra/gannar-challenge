'use client';

import { Activity, Gauge, LayoutDashboard, ListChecks, Scale, Trophy, Users } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import { MobileNav, Sidebar, type NavItem } from 'ui';
import { BACKOFFICE_PATH } from '../lib/constants';
import type { CrossLinks } from '../lib/host-routing';
import { LocaleSwitcher } from './locale-switcher';
import { Wordmark } from './wordmark';
import { BackofficeAccountMenu } from '../features/account/backoffice-account-menu';

export type ShellSection = 'play' | 'backoffice';

interface NavEntry {
  href: string;
  labelKey: 'play' | 'backoffice' | 'overview' | 'players' | 'decisions' | 'rules' | 'operations';
  icon: ReactElement;
}

const ICON_CLASS = 'size-5';

const PLAY_ENTRIES: readonly NavEntry[] = [
  { href: '/', labelKey: 'play', icon: <Trophy aria-hidden={true} className={ICON_CLASS} /> },
  {
    href: BACKOFFICE_PATH,
    labelKey: 'backoffice',
    icon: <Gauge aria-hidden={true} className={ICON_CLASS} />,
  },
];

const BACKOFFICE_ENTRIES: readonly NavEntry[] = [
  {
    href: BACKOFFICE_PATH,
    labelKey: 'overview',
    icon: <LayoutDashboard aria-hidden={true} className={ICON_CLASS} />,
  },
  {
    href: `${BACKOFFICE_PATH}/players`,
    labelKey: 'players',
    icon: <Users aria-hidden={true} className={ICON_CLASS} />,
  },
  {
    href: `${BACKOFFICE_PATH}/decisions`,
    labelKey: 'decisions',
    icon: <ListChecks aria-hidden={true} className={ICON_CLASS} />,
  },
  {
    href: `${BACKOFFICE_PATH}/operations`,
    labelKey: 'operations',
    icon: <Activity aria-hidden={true} className={ICON_CLASS} />,
  },
  {
    href: `${BACKOFFICE_PATH}/rules`,
    labelKey: 'rules',
    icon: <Scale aria-hidden={true} className={ICON_CLASS} />,
  },
  { href: '/', labelKey: 'play', icon: <Trophy aria-hidden={true} className={ICON_CLASS} /> },
];

/** The nav entry whose path is the longest prefix of the current path is the current page. */
function currentHref(entries: readonly NavEntry[], pathname: string): string | undefined {
  const matches = entries.filter(({ href }) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`),
  );
  return matches.sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

/** The entry that leads to the other section goes to the other host when one is configured. */
function externalHref(entry: NavEntry, section: ShellSection, links: CrossLinks): string {
  if (section === 'backoffice' && entry.labelKey === 'play') return links.playUrl ?? entry.href;
  if (section === 'play' && entry.labelKey === 'backoffice') {
    return links.backofficeUrl ?? entry.href;
  }
  return entry.href;
}

/** Header with the demo banner, sidebar on desktop, bottom nav on mobile (conventions/07). */
export function AppShell({
  section,
  crossLinks = {},
  children,
}: {
  section: ShellSection;
  /** Absolute URLs of the other host when the player front and the back office are split (D914). */
  crossLinks?: CrossLinks;
  children: ReactNode;
}): ReactElement {
  const t = useTranslations();
  const pathname = usePathname();
  const entries = section === 'play' ? PLAY_ENTRIES : BACKOFFICE_ENTRIES;
  const current = currentHref(entries, pathname);
  const items: NavItem[] = entries.map((entry) => ({
    href: externalHref(entry, section, crossLinks),
    label: t(`nav.${entry.labelKey}`),
    icon: entry.icon,
    current: entry.href === current,
  }));

  return (
    <div className="flex min-h-screen flex-col">
      <p
        role="note"
        className="bg-demo-banner px-3 py-1 text-center text-xs font-semibold text-demo-banner-text"
      >
        {t('demoBanner.text')}
      </p>
      <header className="gnr-header flex items-center gap-3 px-3 sm:px-4">
        <Link
          href={BACKOFFICE_PATH}
          className="rounded-md outline-none hover:opacity-80 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        >
          <Wordmark label={t('common.appName')} className="h-7 w-auto text-foreground" />
        </Link>
        <Link
          href={BACKOFFICE_PATH}
          className="hidden h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-foreground outline-none hover:brightness-125 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring sm:inline-flex"
        >
          <Gauge aria-hidden={true} className="size-4" />
          {t('nav.backoffice')}
        </Link>
        <div className="ml-auto flex items-center gap-1.5">
          <LocaleSwitcher />
          {section === 'backoffice' ? <BackofficeAccountMenu /> : null}
        </div>
      </header>
      <div className="flex flex-1">
        <Sidebar label={t('nav.mainNavigation')} items={items} />
        <main className="min-w-0 flex-1 p-4 pb-24 min-[1101px]:pb-4">{children}</main>
      </div>
      <MobileNav label={t('nav.mainNavigation')} items={items} />
    </div>
  );
}
