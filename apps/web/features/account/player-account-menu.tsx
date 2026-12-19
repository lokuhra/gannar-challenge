'use client';

import { ChevronDown, LogOut, RotateCcw } from 'lucide-react';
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
import { UserAvatar } from '../../components/gannar-icons';
import { useSessionPlayer } from '../betting/use-betting';
import { LoginLink } from '../player-auth/login-link';
import { BetList } from './bet-list';
import { useBets, useMoney, useResetDemoBalance, useSignOutPlayer } from './use-account';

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
  const money = useMoney();
  const reset = useResetDemoBalance();
  const note = ((): string | null => {
    if (reset.isError) return t('account.resetFailed');
    const result = reset.data;
    if (result === undefined) return null;
    if (result.outcome === 'TOPPED_UP')
      return t('account.resetDone', {
        balance: money(result.balance.total, result.balance.currency),
      });
    if (result.outcome === 'COOLDOWN')
      return t('account.resetCooldown', { seconds: result.retryAfterSeconds ?? 60 });
    return t('account.resetNotNeeded');
  })();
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

/** Account menu of the signed-in player: name, latest bets and Log out; a visitor sees the Log in button (T55). */
export function PlayerAccountMenu(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const [open, setOpen] = useState(false);
  const bets = useBets(LATEST, open && session.data != null);
  const { signOut, isPending } = useSignOutPlayer();
  const everywhere = useSignOutPlayer(true);
  if (session.data === null) return <LoginLink />;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={t('account.menuLabel')}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-box px-2 text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <UserAvatar />
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </DropdownMenuTrigger>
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
