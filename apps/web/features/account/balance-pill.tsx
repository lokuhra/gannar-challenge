'use client';

import { Check, ChevronDown, Search, Wallet } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type ReactElement, type ReactNode } from 'react';
import type { PlayerTopupResult } from 'contracts';
import { DEFAULT_LOCALE, isLocale, type Locale } from 'i18n';
import type { UseMutationResult } from '@tanstack/react-query';
import { Popover, PopoverContent, PopoverTrigger } from 'ui';
import { CountryFlag } from '../../components/country-flag';
import { useSessionPlayer, useWallet } from '../betting/use-betting';
import { OTHER_CURRENCIES, zeroOf } from './currencies';
import { CurrencyIcon } from './currency-icon';
import { useMoney, useResetDemoBalance, useResetNote } from './use-account';

interface Balance {
  currency: string;
  total: string;
  held: string;
  available: string;
}

// No display class here: each control sets its own (the cashier is hidden on a phone)
const BOX =
  'h-12 items-center justify-center gap-2 rounded-md text-[13px] font-bold text-foreground outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';
const SECTION =
  'px-2 pb-1.5 pt-3 text-[11px] font-bold uppercase tracking-wide text-muted-foreground';
// 43 px like the reference's rows
const ROW = 'flex min-h-[43px] items-center gap-2.5 rounded-lg px-2.5';

/** Case and accents do not matter to the search: "dolar" finds "Dólar". */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function Names({ code, name }: { code: string; name: string }): ReactElement {
  return (
    <span className="min-w-0 flex-1 leading-tight">
      <span className="block text-[13px] font-bold">{code}</span>
      <span className="block truncate text-[11px] font-medium text-muted-foreground">{name}</span>
    </span>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <>
      <p className={SECTION}>
        <span id={id}>{title}</span>
        {hint === undefined ? null : (
          <span className="block text-[11px] font-medium normal-case tracking-normal">{hint}</span>
        )}
      </p>
      <ul aria-labelledby={id}>{children}</ul>
    </>
  );
}

/** The USD demo wallet: what can be bet, and below it what the old menu showed (total, held, available). */
function SelectedWallet({ balance }: { balance: Balance }): ReactElement {
  const t = useTranslations('account');
  const money = useMoney();
  const rows = [
    ['total', balance.total],
    ['held', balance.held],
    ['available', balance.available],
  ] as const;
  return (
    <>
      <Section title={t('selected')}>
        <li aria-current="true" className={`${ROW} bg-sidebar-active`}>
          <CountryFlag code="US" className="size-6" />
          <Names code="USD" name={t('currencies.USD')} />
          <span className="text-[13px] font-semibold">
            {money(balance.available, balance.currency)}
          </span>
          <Check aria-hidden={true} className="size-4 shrink-0 text-brand-300" />
        </li>
      </Section>
      <dl className="space-y-1 px-2.5 pt-2 text-xs">
        {rows.map(([key, value]) => (
          <div key={key} className="flex items-center justify-between gap-6">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd className="font-semibold">{money(value, balance.currency)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Currencies({
  balance,
  query,
}: {
  balance: Balance | undefined;
  query: string;
}): ReactElement {
  const t = useTranslations('account');
  const raw = useLocale();
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const wanted = plain(query.trim());
  const matches = (code: string, name: string): boolean =>
    plain(`${code} ${name}`).includes(wanted);
  const selected = balance !== undefined && matches('USD', t('currencies.USD'));
  const others = OTHER_CURRENCIES.filter((c) => matches(c.code, t(`currencies.${c.code}`)));
  return (
    <>
      {selected ? <SelectedWallet balance={balance} /> : null}
      {others.length === 0 ? null : (
        <Section title={t('noBalance')} hint={t('notInDemo')}>
          {others.map((currency) => (
            <li
              key={currency.code}
              aria-disabled="true"
              data-unavailable={true}
              title={t('notInDemo')}
              className={`${ROW} opacity-60`}
            >
              <CurrencyIcon currency={currency} />
              <Names code={currency.code} name={t(`currencies.${currency.code}`)} />
              <span className="text-[13px] font-semibold">{zeroOf(currency, locale)}</span>
              {/* The check's width, so the amounts line up with the selected row */}
              <span aria-hidden={true} className="size-4 shrink-0" />
            </li>
          ))}
        </Section>
      )}
      {selected || others.length > 0 ? null : (
        <p className="px-2 py-4 text-center text-sm text-muted-foreground">{t('noCurrency')}</p>
      )}
    </>
  );
}

function CurrencyPanel({
  balance,
  reset,
}: {
  balance: Balance | undefined;
  reset: UseMutationResult<PlayerTopupResult>;
}): ReactElement {
  const t = useTranslations('account');
  const note = useResetNote(reset);
  const [query, setQuery] = useState('');
  return (
    <>
      <div className="relative">
        <Search
          aria-hidden={true}
          className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          aria-label={t('searchCurrency')}
          placeholder={t('searchCurrency')}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className="h-11 w-full rounded-lg border border-input-border bg-box pl-12 pr-3 text-sm font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:border-ring focus:outline focus:outline-2 focus:outline-offset-1 focus:outline-primary"
        />
      </div>
      <Currencies balance={balance} query={query} />
      <div className="mt-3 border-t border-border pt-3">
        <button
          type="button"
          disabled={reset.isPending}
          onClick={() => {
            reset.mutate();
          }}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-input-border bg-box text-[13px] font-bold text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        >
          <Wallet aria-hidden={true} className="size-4" />
          {reset.isPending ? t('resettingBalance') : t('resetBalance')}
        </button>
        <p role="status" className="pt-2 text-center text-xs text-muted-foreground empty:pt-0">
          {note}
        </p>
      </div>
    </>
  );
}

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
  const [open, setOpen] = useState(false);
  const balance = wallet.data ?? session.data?.balance;
  // A visitor without a session has no balance: the header shows the Log in button instead
  if (session.data === null) return null;
  const label = balance ? money(balance.available, balance.currency) : '—';
  return (
    <div className="flex items-center gap-1.5">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset.reset();
        }}
      >
        <PopoverTrigger
          aria-label={`${label}. ${t('balanceMenu')}`}
          className={`${BOX} inline-flex min-w-24 bg-box px-3 hover:bg-secondary`}
        >
          <span aria-live="polite">{label}</span>
          <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
        </PopoverTrigger>
        <PopoverContent aria-label={t('balanceMenu')} className="w-[340px]">
          <CurrencyPanel balance={balance} reset={reset} />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={t('cashierLabel')}
        title={t('resetBalance')}
        disabled={reset.isPending}
        onClick={() => {
          setOpen(true);
          reset.mutate();
        }}
        className={`${BOX} hidden bg-cashier px-4 uppercase hover:brightness-110 sm:inline-flex`}
      >
        {t('cashier')}
      </button>
    </div>
  );
}
