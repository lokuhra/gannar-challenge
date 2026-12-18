'use client';

import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'ui';
import { useSessionPlayer } from '../betting/use-betting';
import { BetList } from './bet-list';
import { useBets, useSignOutPlayer } from './use-account';

const LATEST = 5;

/** Account menu of the anonymous demo player: its name, latest bets and Sign out (D128). */
export function PlayerAccountMenu(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const [open, setOpen] = useState(false);
  const bets = useBets(LATEST, open && session.isSuccess);
  const { signOut, isPending } = useSignOutPlayer();
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={t('account.menuLabel')}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-box px-2 text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <span className="grid size-7 place-items-center rounded-full bg-secondary">
          <UserRound aria-hidden={true} className="size-4" />
        </span>
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80 p-2">
        <div className="px-3 py-2">
          <p className="text-xs text-muted-foreground">{t('account.demoPlayer')}</p>
          <p className="font-bold">{session.data?.displayName ?? '—'}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('account.latestBets')}</DropdownMenuLabel>
        <div className="px-3 pb-2">
          {bets.isError ? (
            <p role="alert" className="text-sm">
              {t('account.betsError')}
            </p>
          ) : bets.data === undefined ? (
            <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
          ) : bets.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('account.noBets')}</p>
          ) : (
            <BetList bets={bets.data} dense={true} />
          )}
        </div>
        <DropdownMenuItem asChild={true}>
          <Link href="/bets">{t('account.seeAll')}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <p className="px-3 py-1 text-xs text-muted-foreground">{t('account.signOutNote')}</p>
        <DropdownMenuItem
          disabled={isPending}
          onSelect={(event) => {
            event.preventDefault();
            signOut();
          }}
        >
          <LogOut aria-hidden={true} className="size-4" />
          {isPending ? t('account.signingOut') : t('nav.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
