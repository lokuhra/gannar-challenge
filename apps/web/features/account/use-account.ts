'use client';

import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { DemoBet } from 'contracts';
import { useLocale } from 'next-intl';
import { DEFAULT_LOCALE, formatMoneyForLocale, isLocale } from 'i18n';
import { bettingKeys } from '../betting/use-betting';
import { useOpenBetsStore } from '../betting/open-bets-store';
import { useSlipStore } from '../betting/slip-store';
import { getBets, signOutPlayer } from './account-api';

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

/**
 * Sign out of the demo player: the server forgets the cookie, this browser forgets everything it
 * cached about the player, and a full load starts over with a new demo player (D128).
 */
export function useSignOutPlayer(): { signOut: () => void; isPending: boolean } {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: signOutPlayer,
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
