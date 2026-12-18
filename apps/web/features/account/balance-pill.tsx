'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from 'ui';
import { useSessionPlayer, useWallet } from '../betting/use-betting';
import { useMoney } from './use-account';

/**
 * Header balance: the available amount in a pill that opens total / held / available. It is the only
 * place the balance shows, and it reads the same query as the bet flow, so it updates after every
 * bet and settle without polling.
 */
export function BalancePill(): ReactElement | null {
  const t = useTranslations('account');
  const money = useMoney();
  const session = useSessionPlayer();
  const wallet = useWallet(session.data != null);
  const balance = wallet.data ?? session.data?.balance;
  // A visitor without a session has no balance: the header shows the Log in button instead
  if (session.data === null) return null;
  const label = balance ? money(balance.available, balance.currency) : '—';
  const rows = balance
    ? ([
        ['total', balance.total],
        ['held', balance.held],
        ['available', balance.available],
      ] as const)
    : [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label}. ${t('balanceMenu')}`}
        className="inline-flex h-10 min-w-28 items-center justify-center gap-2 rounded-lg bg-box px-3 text-sm font-bold text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <span aria-live="polite">{label}</span>
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="min-w-64 p-3">
        <dl className="space-y-2 text-sm">
          {balance
            ? rows.map(([key, value]) => (
                <div key={key} className="flex items-center justify-between gap-6">
                  <dt className="text-muted-foreground">{t(key)}</dt>
                  <dd className={key === 'available' ? 'font-extrabold' : 'font-semibold'}>
                    {money(value, balance.currency)}
                  </dd>
                </div>
              ))
            : null}
        </dl>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
