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
import { playerAuthApi, type PlayerSession } from '../player-auth/player-auth-api';
import { useOpenBetsStore } from './open-bets-store';
import { placeBet, type PlaceBetInput, type PlaceBetResult } from './place-bet';
import { settleOpenBets } from './settle-match';
import { useSlipStore } from './slip-store';

export const bettingKeys = {
  matches: ['matches'] as const,
  match: (matchId: string) => ['match', matchId] as const,
  session: ['session'] as const,
  wallet: ['wallet'] as const,
  bets: ['bets'] as const,
};

const NEVER_STALE = { staleTime: Infinity, gcTime: Infinity, refetchOnWindowFocus: false } as const;

/** The matches of the list page: loaded once per page load, so a reload is the "new match". */
export function useMatches(): UseQueryResult<DemoMatch[]> {
  return useQuery({
    queryKey: bettingKeys.matches,
    queryFn: bettingApi.getMatches,
    ...NEVER_STALE,
  });
}

/** One match by id (the event page): the id derives the same match, so it survives a reload. */
export function useMatchById(matchId: string): UseQueryResult<DemoMatch> {
  return useQuery({
    queryKey: bettingKeys.match(matchId),
    queryFn: () => bettingApi.getMatch(matchId),
    ...NEVER_STALE,
  });
}

/** The signed-in player (`GET /api/player/me`), or `null` for a visitor who only browses (T55). */
export function useSessionPlayer(): UseQueryResult<PlayerSession | null> {
  return useQuery({
    queryKey: bettingKeys.session,
    queryFn: playerAuthApi.me,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** The signed-in player's balance; waits for the session so the cookie exists before the first read. */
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
          ...(input.selections[0]?.eventName === undefined
            ? {}
            : { matchName: input.selections[0].eventName }),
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
