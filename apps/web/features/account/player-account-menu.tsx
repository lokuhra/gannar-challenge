'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { UserAvatar } from '../../components/gannar-icons';
import { useDeferredControl } from '../../components/use-deferred';
import { useSessionPlayer } from '../betting/use-betting';
import { LoginLink } from '../player-auth/login-link';
import type * as Dropdown from './player-account-dropdown';

const loadDropdown = (): Promise<typeof Dropdown> => import('./player-account-dropdown');

/** Account menu of the signed-in player: name, latest bets and Log out; a visitor sees the Log in button (T55). */
export function PlayerAccountMenu(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const { module, open, setOpen, byKeyboard, closed } = useDeferredControl(loadDropdown, [
    'ArrowDown',
  ]);
  if (session.data === null) return <LoginLink />;
  const trigger = {
    'aria-label': t('account.menuLabel'),
    className:
      'inline-flex h-12 items-center gap-1.5 rounded-lg bg-box px-2 text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring',
    children: (
      <>
        <UserAvatar />
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </>
    ),
  };

  if (module === null) return <button aria-haspopup="menu" {...trigger} {...closed} />;
  const { PlayerAccountDropdown } = module;
  return (
    <PlayerAccountDropdown
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      byKeyboard={byKeyboard}
    />
  );
}
