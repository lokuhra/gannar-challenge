'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { useDeferredControl } from '../../components/use-deferred';
import { useSessionPlayer, useWallet } from '../betting/use-betting';
import { useMoney, useResetDemoBalance } from './use-account';
import type * as Popover from './balance-popover';

const loadPopover = (): Promise<typeof Popover> => import('./balance-popover');

// No display class here: each control sets its own (the cashier is hidden on a phone)
const BOX =
  'h-12 items-center justify-center gap-2 rounded-md text-[13px] font-bold text-foreground outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';
/**
 * Header balance, laid out like gannar.com (T105): the available amount opens the currency menu, and the green
 * Cashier button beside it does the only cashier operation the demo has, the top-up. It reads the same query
 * as the bet flow, so it updates after every bet and settle without polling.
 */
export function BalancePill(): ReactElement | null {
  const t = useTranslations('account');
  const money = useMoney();
  const session = useSessionPlayer();
  const wallet = useWallet(session.data != null);
  const reset = useResetDemoBalance();
  const { module, open, setOpen, show, closed } = useDeferredControl(loadPopover);
  const balance = wallet.data ?? session.data?.balance;
  // A visitor without a session has no balance: the header shows the Log in button instead
  if (session.data === null) return null;
  const label = balance ? money(balance.available, balance.currency) : '—';
  const trigger = {
    'aria-label': `${label}. ${t('balanceMenu')}`,
    className: `${BOX} inline-flex min-w-24 bg-box px-3 hover:bg-secondary`,
    children: (
      <>
        <span aria-live="polite">{label}</span>
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </>
    ),
  };
  const Menu = module?.BalancePopover;
  return (
    <div className="flex items-center gap-1.5">
      {Menu === undefined ? (
        <button aria-haspopup="dialog" {...trigger} {...closed} />
      ) : (
        <Menu
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) reset.reset();
          }}
          trigger={trigger}
          balance={balance}
          reset={reset}
        />
      )}
      <button
        type="button"
        aria-label={t('cashierLabel')}
        title={t('resetBalance')}
        disabled={reset.isPending}
        onClick={() => {
          show();
          reset.mutate();
        }}
        className={`${BOX} hidden bg-cashier px-4 uppercase hover:brightness-110 sm:inline-flex`}
      >
        {t('cashier')}
      </button>
    </div>
  );
}
