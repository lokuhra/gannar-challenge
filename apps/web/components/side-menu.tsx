'use client';

import { Clock, History, Radio, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type ReactNode } from 'react';
import { cn } from 'ui';
import { LocaleSwitcher } from './locale-switcher';
import { FootballMenuIcon, SportsMenuIcon } from './menu-icons';

// Flat rows from edge to edge, like gannar.com's (T106); the focus ring stays inside the scrolling column
const ROW =
  'mr-2 flex h-[42px] shrink-0 items-center gap-3 rounded-r-md border border-transparent px-2 focus-visible:-outline-offset-2text-sm font-semibold text-text-100 outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring aria-[current=page]:border-[#85c7ff26] aria-[current=page]:bg-sidebar-active aria-[current=page]:text-foreground aria-[current=page]:[&_svg]:text-brand-300 aria-[current=page]:hover:brightness-125';
const ICON = 'size-5 shrink-0';
// Sub items of the Sports group (design/gannar/reference/sidebar-items.md, not part of the public copy)
const SUB =
  'mr-2 flex h-[42px] shrink-0 items-center gap-2 rounded-r-md border border-transparent px-2 focus-visible:-outline-offset-2text-[13px] font-medium text-[#B5B4CE] outline-none hover:bg-[#283152] focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring aria-[current=page]:border-[#85c7ff26] aria-[current=page]:bg-sidebar-active aria-[current=page]:text-foreground [&_svg]:text-[#7D7E97] aria-[current=page]:[&_svg]:text-brand-300 [&>span:last-child]:truncate [&>span:last-child]:text-white aria-[current=page]:hover:brightness-125';
const SUB_ICON = 'size-[18px] shrink-0';

function Row({
  href,
  current,
  icon,
  onNavigate,
  className = ROW,
  children,
}: {
  href: string;
  current: boolean;
  icon: ReactNode;
  className?: string;
  onNavigate?: (() => void) | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={className}
      {...(onNavigate ? { onClick: onNavigate } : {})}
    >
      {icon}
      <span>{children}</span>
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
        icon={<FootballMenuIcon />}
        className={SUB}
        onNavigate={onNavigate}
      >
        {t('football')}
      </Row>
      <Row
        href="/live"
        current={pathname === '/live'}
        icon={<Radio aria-hidden={true} className={SUB_ICON} />}
        className={SUB}
        onNavigate={onNavigate}
      >
        {t('live')}
      </Row>
      <Row
        href="/upcoming"
        current={pathname === '/upcoming'}
        icon={<Clock aria-hidden={true} className={SUB_ICON} />}
        className={SUB}
        onNavigate={onNavigate}
      >
        {t('upcoming')}
      </Row>
      <Row
        href="/bets"
        current={pathname === '/bets'}
        icon={<History aria-hidden={true} className={SUB_ICON} />}
        className={SUB}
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
    <div className="bg-box/60 pb-1">
      <button
        type="button"
        aria-expanded={sportsOpen}
        aria-controls="side-menu-sports"
        onClick={() => {
          setSportsOpen((open) => !open);
        }}
        className="group relative mb-1 flex h-[42px] w-full items-center gap-2 overflow-hidden border-y border-[var(--gnr-foundation-200)] bg-[var(--gnr-overlay-tinted-10)] px-2 text-[13px] font-medium text-white outline-none hover:bg-[var(--gnr-overlay-tinted-15)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span
          data-shine
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.22),transparent)] opacity-0 transition duration-700 group-hover:translate-x-full group-hover:opacity-100 motion-reduce:hidden"
        />
        <SportsMenuIcon />
        <span className="flex-1 truncate text-left">{t('sports')}</span>
        <span
          data-chevron-box
          className="grid size-[25px] shrink-0 place-items-center rounded-[3px] border border-[var(--gnr-overlay-tinted-40)] bg-[rgba(125,126,151,.2)]"
        >
          <svg
            viewBox="0 0 10 15"
            fill="none"
            stroke="#E8E5FF"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={cn(
              'h-[10px] w-[8px] transition-transform duration-200 motion-reduce:transition-none',
              sportsOpen ? '-rotate-90' : '',
            )}
          >
            <path d="m1.257 13.258 6.589-6-6.59-6" />
          </svg>
        </span>
      </button>
      <div id="side-menu-sports" hidden={!sportsOpen} className="flex flex-col">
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
    <div className="flex h-full flex-col">
      <nav aria-label={nav('mainNavigation')} className="flex flex-1 flex-col">
        <SportsGroup pathname={pathname} onNavigate={onNavigate} />
        <hr className="mb-1 border-border" />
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
