'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { DemoBet, PlayerTopupResult } from 'contracts';
import { useLocale, useTranslations } from 'next-intl';
import { DEFAULT_LOCALE, formatMoneyForLocale, isLocale } from 'i18n';
import { bettingKeys } from '../betting/use-betting';
import { useOpenBetsStore } from '../betting/open-bets-store';
import { useSlipStore } from '../betting/slip-store';
import { playerAuthApi } from '../player-auth/player-auth-api';
import { getBets } from './account-api';

/** Latest bets; `bettingKeys.bets` is invalidated after every bet and settle, so it follows the wallet. */
export function useBets(limit: number, enabled = true): UseQueryResult<DemoBet[]> {
  return useQuery({
    queryKey: [...bettingKeys.bets, limit],
    queryFn: () => getBets(limit),
    enabled,
  });
}

/** Amount formatter for the active locale ("990,00 US$" in es). */
export function useMoney(): (amount: string, currency: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return (amount, currency) => formatMoneyForLocale(amount, currency, locale);
}

/** "Reset demo balance" (T55a): the wallet and the bets list follow the result. */
export function useResetDemoBalance(): UseMutationResult<PlayerTopupResult> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: playerAuthApi.topup,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: bettingKeys.wallet });
      void queryClient.invalidateQueries({ queryKey: bettingKeys.session });
    },
  });
}

/** What the server answered to the top-up, as the status line both menus show; null before any answer. */
export function useResetNote(reset: UseMutationResult<PlayerTopupResult>): string | null {
  const t = useTranslations('account');
  const money = useMoney();
  if (reset.isError) return t('resetFailed');
  const result = reset.data;
  if (result === undefined) return null;
  if (result.outcome === 'TOPPED_UP')
    return t('resetDone', { balance: money(result.balance.total, result.balance.currency) });
  if (result.outcome === 'COOLDOWN')
    return t('resetCooldown', { seconds: result.retryAfterSeconds ?? 60 });
  return t('resetNotNeeded');
}

/**
 * Log out: the server ends the session (its token version is bumped), this browser forgets everything it
 * cached about the player and a full load shows the page as a visitor (T55).
 */
export function useSignOutPlayer(everywhere = false): { signOut: () => void; isPending: boolean } {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: everywhere ? playerAuthApi.logoutEverywhere : playerAuthApi.logout,
    onSuccess: () => {
      queryClient.clear();
      useSlipStore.getState().clear();
      useOpenBetsStore.getState().clear();
      window.location.assign('/');
    },
  });
  return {
    signOut: () => {
      mutation.mutate();
    },
    isPending: mutation.isPending,
  };
}
