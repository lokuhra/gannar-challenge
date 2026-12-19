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

/** Live matches move, so the list and the event page ask again every few seconds (T67). */
export const LIVE_REFRESH_MS = 5000;
/** TanStack Query pauses an interval while the tab is hidden when `refetchIntervalInBackground` is false. */
const LIVE = {
  staleTime: 0,
  refetchInterval: LIVE_REFRESH_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
} as const;

/** The matches of the list page, refreshed every few seconds while the tab is visible (T67). */
export function useMatches(): UseQueryResult<DemoMatch[]> {
  return useQuery({
    queryKey: bettingKeys.matches,
    queryFn: bettingApi.getMatches,
    ...LIVE,
  });
}

/** One match by id: the id derives the same match; refreshed like the list (T67). No id, no request (T69). */
export function useMatchById(matchId: string): UseQueryResult<DemoMatch> {
  return useQuery({
    queryKey: bettingKeys.match(matchId),
    queryFn: () => bettingApi.getMatch(matchId),
    enabled: matchId !== '',
    ...LIVE,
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

/** Errors that say the key can place nothing more: its bet is over, or it names another one. */
const isSpentKey = (code: string): boolean =>
  ['IDEMPOTENCY_CONFLICT', 'INVALID_STATE', 'RESERVE_EXPIRED'].includes(code);

/** Place bet: the balance is refetched after every outcome, accepted or not. */
export function usePlaceBet(
  matchId: string,
  onDone: (result: PlaceBetResult) => void,
): UseMutationResult<PlaceBetResult, Error, PlaceBetInput> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceBetInput) => placeBet(input),
    onSuccess: async (result, input) => {
      // After these answers this attempt is over; after any other the player retries the same one (T69).
      if (result.kind === 'rejected' || (result.kind === 'error' && isSpentKey(result.code))) {
        useSlipStore.getState().endAttempt();
      }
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
      // A refusal may mean the match moved: read it again so the slip says what changed (T68).
      await Promise.all([
        ...(result.kind === 'rejected'
          ? [queryClient.invalidateQueries({ queryKey: bettingKeys.match(matchId) })]
          : []),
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
