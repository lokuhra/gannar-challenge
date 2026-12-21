'use client';

import { LogOut, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ButtonHTMLAttributes, ReactElement } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'ui';
import { useOpenedByKeyboard } from '../../components/use-deferred';
import { useSessionPlayer } from '../betting/use-betting';
import { BetList } from './bet-list';
import { useBets, useResetDemoBalance, useResetNote, useSignOutPlayer } from './use-account';

/** The latest bets of the account, or why there are none to show. */
function LatestBets({ bets }: { bets: ReturnType<typeof useBets> }): ReactElement {
  const t = useTranslations();
  return (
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
  );
}

/** "Reset demo balance" and what the server answered, in a status line under it (T55a). */
function ResetBalanceItem(): ReactElement {
  const t = useTranslations();
  const reset = useResetDemoBalance();
  const note = useResetNote(reset);
  return (
    <>
      <DropdownMenuItem
        disabled={reset.isPending}
        onSelect={(event) => {
          event.preventDefault();
          reset.mutate();
        }}
      >
        <RotateCcw aria-hidden={true} className="size-4" />
        {reset.isPending ? t('account.resettingBalance') : t('account.resetBalance')}
      </DropdownMenuItem>
      <p role="status" className="px-3 pb-1 text-xs text-muted-foreground empty:hidden">
        {note}
      </p>
    </>
  );
}

const LATEST = 5;

/** The account menu itself, loaded when the player reaches for its button (T182). */
export function PlayerAccountDropdown({
  open,
  onOpenChange,
  trigger,
  byKeyboard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ButtonHTMLAttributes<HTMLButtonElement>;
  byKeyboard: boolean;
}): ReactElement {
  useOpenedByKeyboard(byKeyboard);
  const t = useTranslations();
  const session = useSessionPlayer();
  const bets = useBets(LATEST, open && session.data != null);
  const { signOut, isPending } = useSignOutPlayer();
  const everywhere = useSignOutPlayer(true);
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger {...trigger} />
      <DropdownMenuContent className="w-80 p-2">
        <div className="px-3 py-2">
          <p className="text-xs text-muted-foreground">{t('account.signedInAs')}</p>
          <p className="font-bold">{session.data?.displayName ?? '—'}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('account.latestBets')}</DropdownMenuLabel>
        <LatestBets bets={bets} />
        <DropdownMenuItem asChild={true}>
          <Link href="/bets">{t('account.seeAll')}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <ResetBalanceItem />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={everywhere.isPending}
          onSelect={(event) => {
            event.preventDefault();
            everywhere.signOut();
          }}
        >
          <LogOut aria-hidden={true} className="size-4" />
          {t('account.signOutEverywhere')}
        </DropdownMenuItem>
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
