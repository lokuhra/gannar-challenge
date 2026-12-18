'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { Balance, DemoMatch, DemoMatchResults, DemoPlayer } from 'contracts';
import { bettingApi } from './betting-api';
import { useOpenBetsStore } from './open-bets-store';
import { placeBet, type PlaceBetInput, type PlaceBetResult } from './place-bet';
import { settleOpenBets } from './settle-match';
import { useSlipStore } from './slip-store';

export const bettingKeys = {
  match: ['match'] as const,
  players: ['players'] as const,
  wallet: (playerId: string) => ['wallet', playerId] as const,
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

export function usePlayers(): UseQueryResult<DemoPlayer[]> {
  return useQuery({ queryKey: bettingKeys.players, queryFn: bettingApi.listPlayers });
}

export function useWallet(playerId: string | null): UseQueryResult<Balance> {
  return useQuery({
    queryKey: bettingKeys.wallet(playerId ?? ''),
    queryFn: () => bettingApi.getWallet(playerId ?? ''),
    enabled: playerId !== null,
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
          playerId: input.playerId,
          matchId,
          stake: input.stake,
          potentialPayout: result.potentialPayout,
          selections: input.selections.map(({ market, selectionId, label, odds }) => ({
            market,
            selectionId,
            label,
            odds,
          })),
        });
        useSlipStore.getState().clear();
      }
      await queryClient.invalidateQueries({ queryKey: bettingKeys.wallet(input.playerId) });
      onDone(result);
    },
  });
}

/** Finish match: settles the open bets of the match, then refreshes every balance involved. */
export function useFinishMatch(
  matchId: string,
  onDone: () => void,
): UseMutationResult<DemoMatchResults | null, Error, void> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => settleOpenBets(matchId, useOpenBetsStore.getState().bets),
    onSuccess: async () => {
      useOpenBetsStore.getState().removeMatch(matchId);
      await queryClient.invalidateQueries({ queryKey: ['wallet'] });
      onDone();
    },
  });
}
