'use client';

import { Trophy } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Drawer, DrawerContent, DrawerTitle } from 'ui';
import { BalancePill } from '../features/account/balance-pill';
import { PlayerAccountMenu } from '../features/account/player-account-menu';
import { LocaleSwitcher } from './locale-switcher';
import { MenuIcon } from './gannar-icons';
import { FirstPageContext } from './first-page-context';
import { SideMenu } from './side-menu';
import { Wordmark } from './wordmark';

const SQUARE =
  'size-10 shrink-0 place-items-center rounded-md text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

/** The first block of the header: as wide as the side menu, with the same divider (T106). */
function HeaderLeft({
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
    <div
      data-header-left
      className="flex h-full shrink-0 items-center gap-2 pl-1 min-[1101px]:w-[230px] min-[1101px]:border-r min-[1101px]:border-sidebar-border min-[1101px]:pr-3"
    >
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
      {/* gannar.com switches Casino / Sports here; only Sports exists, so it is the one, selected, entry */}
      <div className="hidden h-12 w-36 rounded-md border border-border bg-box p-1 lg:flex min-[1101px]:w-auto min-[1101px]:flex-1">
        <Link
          href="/"
          className="flex flex-1 items-center justify-center gap-1.5 rounded bg-sports text-[13px] font-bold text-foundation-900 outline-none hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Trophy aria-hidden={true} className="size-4" />
          {t('menu.sportsTab')}
        </Link>
      </div>
    </div>
  );
}

function PlayerHeader({
  railOpen,
  onToggleRail,
  onOpenDrawer,
}: {
  railOpen: boolean;
  onToggleRail: () => void;
  onOpenDrawer: () => void;
}): ReactElement {
  const t = useTranslations('common');
  return (
    <header className="gnr-header flex items-center">
      <HeaderLeft railOpen={railOpen} onToggleRail={onToggleRail} onOpenDrawer={onOpenDrawer} />
      <div className="min-w-0 flex-1">
        {/* The same centred column as the page under it, so the logo starts where the content starts */}
        <div
          data-header-content
          className="mx-auto grid w-full max-w-[1500px] grid-cols-[auto_1fr_auto] items-center gap-2 px-2 sm:grid-cols-[1fr_auto_1fr] sm:px-4"
        >
          <div>
            <Link
              href="/"
              className="hidden w-fit rounded-md outline-none hover:opacity-80 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring sm:block"
            >
              <Wordmark label={t('appName')} className="h-9 w-auto text-foreground" />
            </Link>
          </div>
          <div className="justify-self-center">
            <BalancePill />
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <LocaleSwitcher />
            <PlayerAccountMenu />
          </div>
        </div>
      </div>
    </header>
  );
}

/** The demo banner (D009) and the header, stuck to the top together. */
function PlayerTop(props: Parameters<typeof PlayerHeader>[0]): ReactElement {
  const t = useTranslations('demoBanner');
  return (
    <div className="player-top">
      <p
        role="note"
        // Always 24 px, because `--player-top` counts on it: on a phone es and pt take two 12 px lines (T111)
        className="flex h-6 items-center justify-center bg-demo-banner px-3 text-center text-[11px] font-semibold leading-3 text-demo-banner-text sm:text-xs sm:leading-4"
      >
        {t('text')}
      </p>
      <PlayerHeader {...props} />
    </div>
  );
}

/**
 * Shell of the player front, laid out like gannar.com (T106): banner and header stick together; menu button
 * and Sports switch over a full-height side menu; wordmark, the balance with Cashier in the centre, and the
 * account and language boxes on the right. Every control does something (T41b, D128): no search, bell or
 * chat, because nothing is behind them.
 */
export function PlayerShell({ children }: { children: ReactNode }): ReactElement {
  const t = useTranslations();
  const [railOpen, setRailOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();
  const [arrival] = useState(pathname);
  const [moved, setMoved] = useState(false);
  if (!moved && pathname !== arrival) setMoved(true);
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-foreground"
      >
        {t('menu.skipToMain')}
      </a>
      <PlayerTop
        railOpen={railOpen}
        onToggleRail={() => {
          setRailOpen((open) => !open);
        }}
        onOpenDrawer={() => {
          setDrawerOpen(true);
        }}
      />
      <div data-player-body className="flex flex-1">
        <aside
          id="side-rail"
          hidden={!railOpen}
          className="hidden w-[230px] shrink-0 border-r border-sidebar-border bg-sidebar min-[1101px]:block"
        >
          {/* A full-height column under the header, stuck there like the bet slip (T102, T106), with its own
              scroll when the screen is short. */}
          <div className="sticky top-[var(--player-top)] h-[calc(100dvh-var(--player-top))] overflow-y-auto overscroll-contain">
            {railOpen ? <SideMenu /> : null}
          </div>
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none">
          <div className="mx-auto w-full max-w-[1468px]">
            <FirstPageContext value={!moved}>{children}</FirstPageContext>
          </div>
        </main>
      </div>
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent closeLabel={t('menu.close')} className="px-0">
          <DrawerTitle className="mb-2 flex h-10 items-center pl-4">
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
