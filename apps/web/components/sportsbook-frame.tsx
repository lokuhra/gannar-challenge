'use client';

import { Ticket } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { SlipPanel } from '../features/betting/slip-panel';
import { SLIP_ID, SlipSkipLink } from '../features/betting/slip-skip-link';
import { MAX_SELECTIONS, useSlipStore } from '../features/betting/slip-store';
import { useDeferred } from './use-deferred';
import type * as Sheet from '../features/betting/slip-drawer';

const loadSheet = (): Promise<typeof Sheet> => import('../features/betting/slip-drawer');

const DESKTOP = '(min-width: 1101px)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/** True on the desktop layout; false on the server and where there is no `matchMedia`. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => false,
  );
}

/**
 * Page area of the sportsbook: content plus the bet slip. On desktop the slip is a panel on the right;
 * on mobile a bar with the pick count opens it as a bottom sheet. Only one of the two is mounted, so the
 * stake field and the labels exist once.
 */
export function SportsbookFrame({ children }: { children: ReactNode }): ReactElement {
  const t = useTranslations('slip');
  const desktop = useIsDesktop();
  const count = useSlipStore((state) => state.selections.length);
  // A phone shows the slip only in the sheet: a refused fourth match is said on the bar itself
  const full = useSlipStore((state) => state.full);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheet = useDeferred(loadSheet);
  return (
    <div className="grid gap-4 pb-16 min-[1101px]:grid-cols-[minmax(0,1fr)_300px] min-[1101px]:pb-0">
      <div className="min-w-0">
        <SlipSkipLink />
        {children}
      </div>
      {desktop ? (
        <aside
          id={SLIP_ID}
          tabIndex={-1}
          aria-label={t('panel')}
          className="h-fit rounded-xl bg-card p-3 min-[1101px]:sticky min-[1101px]:top-[calc(var(--player-top)+12px)]"
        >
          <SlipPanel />
        </aside>
      ) : (
        <>
          <button
            id={SLIP_ID}
            type="button"
            aria-haspopup="dialog"
            className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-center gap-2 bg-primary text-sm font-bold text-foreground outline-none hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            onPointerEnter={sheet.preload}
            onFocus={sheet.preload}
            onClick={() => {
              sheet.summon();
              setSheetOpen(true);
            }}
          >
            <Ticket aria-hidden={true} className="size-5" />
            {full ? t('maxSelections', { max: MAX_SELECTIONS }) : t('openSheet', { count })}
          </button>
          <span role="status" className="sr-only">
            {full ? t('maxSelections', { max: MAX_SELECTIONS }) : ''}
          </span>
          {sheet.module ? (
            <sheet.module.SlipDrawer open={sheetOpen} onOpenChange={setSheetOpen} />
          ) : null}
        </>
      )}
    </div>
  );
}
