'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Drawer, DrawerContent, DrawerTitle } from 'ui';
import { SideMenu } from './side-menu';
import { Wordmark } from './wordmark';

/** The side menu as a drawer (phone and tablet), loaded when the menu button is reached for (T182). */
export function MenuDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const t = useTranslations();
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent closeLabel={t('menu.close')} className="px-0">
        <DrawerTitle className="mb-2 flex h-10 items-center pl-4">
          <Wordmark label={t('common.appName')} className="h-6 w-auto text-foreground" />
        </DrawerTitle>
        <SideMenu
          onNavigate={() => {
            onOpenChange(false);
          }}
        />
      </DrawerContent>
    </Drawer>
  );
}
