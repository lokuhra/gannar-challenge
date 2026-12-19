'use client';

import { Trophy } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Drawer, DrawerContent, DrawerTitle } from 'ui';
import { BalancePill } from '../features/account/balance-pill';
import { PlayerAccountMenu } from '../features/account/player-account-menu';
import { LocaleSwitcher } from './locale-switcher';
import { MenuIcon } from './gannar-icons';
import { SideMenu } from './side-menu';
import { Wordmark } from './wordmark';

const SQUARE =
  'size-10 place-items-center rounded-lg bg-box text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

function PlayerHeader({
  railOpen,
  onToggleRail,
  onOpenDrawer,
}: {
  railOpen: boolean;
  onToggleRail: () => void;
  onOpenDrawer: () => void;
}): ReactElement {
  const t = useTranslations();
  return (
    <header className="gnr-header grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-label={t('menu.open')}
          aria-haspopup="dialog"
          className={`${SQUARE} grid min-[1101px]:hidden`}
          onClick={() => {
            onOpenDrawer();
          }}
        >
          <MenuIcon />
        </button>
        <button
          type="button"
          aria-label={t('menu.toggleRail')}
          aria-expanded={railOpen}
          aria-controls="side-rail"
          className={`${SQUARE} hidden min-[1101px]:grid`}
          onClick={() => {
            onToggleRail();
          }}
        >
          <MenuIcon />
        </button>
        <Link
          href="/"
          className="hidden h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-foreground outline-none hover:brightness-125 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring lg:inline-flex"
        >
          <Trophy aria-hidden={true} className="size-4" />
          {t('menu.sportsTab')}
        </Link>
        <Link
          href="/"
          className="hidden rounded-md outline-none hover:opacity-80 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring sm:block"
        >
          <Wordmark label={t('common.appName')} className="h-7 w-auto text-foreground" />
        </Link>
      </div>
      <BalancePill />
      <div className="flex items-center justify-end gap-1.5">
        <LocaleSwitcher />
        <PlayerAccountMenu />
      </div>
    </header>
  );
}

/**
 * Shell of the player front, laid out like gannar.com: menu button and Sports tab, wordmark, the
 * balance in the centre, and the account and language boxes on the right. Every control does
 * something (T41b, D128): no search, bell, chat or cashier, because nothing is behind them.
 */
export function PlayerShell({ children }: { children: ReactNode }): ReactElement {
  const t = useTranslations();
  const [railOpen, setRailOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-foreground"
      >
        {t('menu.skipToMain')}
      </a>
      <p
        role="note"
        className="bg-demo-banner px-3 py-1 text-center text-xs font-semibold text-demo-banner-text"
      >
        {t('demoBanner.text')}
      </p>
      <PlayerHeader
        railOpen={railOpen}
        onToggleRail={() => {
          setRailOpen((open) => !open);
        }}
        onOpenDrawer={() => {
          setDrawerOpen(true);
        }}
      />
      <div className="flex flex-1">
        <aside
          id="side-rail"
          hidden={!railOpen}
          className="gnr-sidebar hidden shrink-0 min-[1101px]:block"
        >
          {/* Stuck below the header like the bet slip (T102); its own scroll when the screen is short. The
              height leaves out the banner, the header and the rail's top padding, so a short page does not
              start to scroll. */}
          <div className="sticky top-20 h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain px-3 py-0.5">
            {railOpen ? <SideMenu /> : null}
          </div>
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none">
          {children}
        </main>
      </div>
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent closeLabel={t('menu.close')}>
          <DrawerTitle className="mb-2 flex h-10 items-center pl-1">
            <Wordmark label={t('common.appName')} className="h-6 w-auto text-foreground" />
          </DrawerTitle>
          <SideMenu
            onNavigate={() => {
              setDrawerOpen(false);
            }}
          />
        </DrawerContent>
      </Drawer>
    </div>
  );
}
