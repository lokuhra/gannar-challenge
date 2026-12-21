'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Drawer, DrawerContent, DrawerTitle } from 'ui';
import { SlipPanel } from './slip-panel';

/** The bet slip as a bottom sheet (phone and tablet), loaded when its bar is reached for (T182). */
export function SlipDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const t = useTranslations('slip');
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent side="bottom" closeLabel={t('closeSheet')}>
        <DrawerTitle className="pr-12 text-base font-bold">{t('title')}</DrawerTitle>
        <SlipPanel />
      </DrawerContent>
    </Drawer>
  );
}
