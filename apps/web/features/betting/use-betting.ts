'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { Balance, DemoMatch } from 'contracts';
import { bettingApi } from './betting-api';
import type { SessionPlayer } from './bff-schemas';
import { useOpenBetsStore } from './open-bets-store';
import { placeBet, type PlaceBetInput, type PlaceBetResult } from './place-bet';
import { settleOpenBets } from './settle-match';
import { useSlipStore } from './slip-store';

export const bettingKeys = {
  match: ['match'] as const,
  session: ['session'] as const,
  wallet: ['wallet'] as const,
  bets: ['bets'] as const,
};

/** One match per page load: it is never refetched, so a reload is the "new match". */
export function useMatch(): UseQueryResult<DemoMatch> {
  return useQuery({
    queryKey: bettingKeys.match,
    queryFn: bettingApi.getMatch,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** The demo player of this browser (D913): created with its cookie on the first visit, then reused. */
export function useSessionPlayer(): UseQueryResult<SessionPlayer> {
  return useQuery({
    queryKey: bettingKeys.session,
    queryFn: bettingApi.startSession,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** The session player's balance; waits for the session so the cookie exists before the first read. */
export function useWallet(hasSession: boolean): UseQueryResult<Balance> {
  return useQuery({
    queryKey: bettingKeys.wallet,
    queryFn: bettingApi.getWallet,
    enabled: hasSession,
  });
}

/** Place bet: the balance is refetched after every outcome, accepted or not. */
export function usePlaceBet(
  matchId: string,
  onDone: (result: PlaceBetResult) => void,
): UseMutationResult<PlaceBetResult, Error, PlaceBetInput> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceBetInput) => placeBet(input),
    onSuccess: async (result, input) => {
      if (result.kind === 'accepted') {
        useOpenBetsStore.getState().add({
          reserveId: result.reserveId,
          matchId,
          stake: input.stake,
          potentialPayout: result.potentialPayout,
          ticket: result.ticket,
          selections: input.selections.map(({ market, selectionId, label, odds }) => ({
            market,
            selectionId,
            label,
            odds,
          })),
        });
        useSlipStore.getState().clear();
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bettingKeys.wallet }),
        queryClient.invalidateQueries({ queryKey: bettingKeys.bets }),
      ]);
      onDone(result);
    },
  });
}

/** Finish match: settles the open bets of the match, then refreshes the balance. */
export function useFinishMatch(
  matchId: string,
  onDone: () => void,
): UseMutationResult<Awaited<ReturnType<typeof settleOpenBets>>, Error, void> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => settleOpenBets(matchId, useOpenBetsStore.getState().bets),
    onSuccess: async () => {
      useOpenBetsStore.getState().removeMatch(matchId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bettingKeys.wallet }),
        queryClient.invalidateQueries({ queryKey: bettingKeys.bets }),
      ]);
      onDone();
    },
  });
}
