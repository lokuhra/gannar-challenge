'use client';

import { ChevronDown, Clock, History, Radio, ShieldCheck, Trophy } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type ReactNode } from 'react';
import { cn } from 'ui';
import { BallIcon } from './ball-icon';
import { LocaleSwitcher } from './locale-switcher';

const ROW =
  'flex h-11 items-center gap-3 rounded-lg border border-transparent px-3 text-sm font-semibold text-text-100 outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring aria-[current=page]:border-[#85c7ff26] aria-[current=page]:bg-sidebar-active aria-[current=page]:text-foreground aria-[current=page]:[&_svg]:text-brand-300';
const ICON = 'size-5 shrink-0';

function Row({
  href,
  current,
  icon,
  onNavigate,
  children,
}: {
  href: string;
  current: boolean;
  icon: ReactNode;
  onNavigate?: (() => void) | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={ROW}
      {...(onNavigate ? { onClick: onNavigate } : {})}
    >
      {icon}
      {children}
    </Link>
  );
}

function SportsRows({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: (() => void) | undefined;
}): ReactElement {
  const t = useTranslations('menu');
  return (
    <>
      <Row
        href="/"
        current={pathname === '/' || pathname.startsWith('/match/')}
        icon={<BallIcon className={ICON} />}
        onNavigate={onNavigate}
      >
        {t('football')}
      </Row>
      <Row
        href="/live"
        current={pathname === '/live'}
        icon={<Radio aria-hidden={true} className={ICON} />}
        onNavigate={onNavigate}
      >
        {t('live')}
      </Row>
      <Row
        href="/upcoming"
        current={pathname === '/upcoming'}
        icon={<Clock aria-hidden={true} className={ICON} />}
        onNavigate={onNavigate}
      >
        {t('upcoming')}
      </Row>
      <Row
        href="/bets"
        current={pathname === '/bets'}
        icon={<History aria-hidden={true} className={ICON} />}
        onNavigate={onNavigate}
      >
        {t('history')}
      </Row>
    </>
  );
}

function SportsGroup({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: (() => void) | undefined;
}): ReactElement {
  const t = useTranslations('menu');
  const [sportsOpen, setSportsOpen] = useState(true);
  return (
    <div className="rounded-xl border border-border bg-box/60 p-1">
      <div className="flex h-11 items-center gap-3 px-3 text-sm font-semibold text-text-100">
        <Trophy aria-hidden={true} className={ICON} />
        <span className="flex-1">{t('sports')}</span>
        <button
          type="button"
          aria-expanded={sportsOpen}
          aria-controls="side-menu-sports"
          aria-label={t('toggleGroup', { name: t('sports') })}
          onClick={() => {
            setSportsOpen((open) => !open);
          }}
          className="grid size-7 place-items-center rounded-md bg-secondary outline-none hover:bg-secondary-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        >
          <ChevronDown
            aria-hidden={true}
            className={cn('size-4 transition-transform', sportsOpen ? 'rotate-180' : '')}
          />
        </button>
      </div>
      <div id="side-menu-sports" hidden={!sportsOpen} className="flex flex-col gap-1">
        <SportsRows pathname={pathname} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

/**
 * Side menu of the player front (rail on desktop, drawer on mobile). Only real destinations: the sports group
 * (Football, Live, Upcoming, History = my bets), the responsible gaming page and the language.
 */
export function SideMenu({ onNavigate }: { onNavigate?: (() => void) | undefined }): ReactElement {
  const t = useTranslations('menu');
  const nav = useTranslations('nav');
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col gap-2">
      <nav aria-label={nav('mainNavigation')} className="flex flex-1 flex-col gap-1">
        <SportsGroup pathname={pathname} onNavigate={onNavigate} />
        <hr className="my-1 border-border" />
        <Row
          href="/responsible-gaming"
          current={pathname === '/responsible-gaming'}
          icon={<ShieldCheck aria-hidden={true} className={ICON} />}
          onNavigate={onNavigate}
        >
          {t('responsibleGaming')}
        </Row>
      </nav>
      <hr className="border-border" />
      <LocaleSwitcher row={true} />
    </div>
  );
}
