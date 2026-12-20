'use client';

import {
  useMutation,
  useQueries,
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
import { settleOpenBets, type OpenBet } from './settle-match';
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

const matchQuery = (
  matchId: string,
): typeof LIVE & {
  queryKey: ReturnType<typeof bettingKeys.match>;
  queryFn: () => Promise<DemoMatch>;
} => ({
  queryKey: bettingKeys.match(matchId),
  queryFn: () => bettingApi.getMatch(matchId),
  ...LIVE,
});

/** One match by id: the id derives the same match; refreshed like the list (T67). No id, no request (T69). */
export function useMatchById(matchId: string): UseQueryResult<DemoMatch> {
  return useQuery({ ...matchQuery(matchId), enabled: matchId !== '' });
}

/** The matches of the legs of a slip, in their order (D949). An empty list asks nothing. */
export function useMatchesById(matchIds: readonly string[]): UseQueryResult<DemoMatch>[] {
  return useQueries({ queries: matchIds.map(matchQuery) });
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

/** What the browser keeps of an accepted bet; an accumulator names the match of each leg (D949). */
function openBetOf(
  input: PlaceBetInput,
  result: Extract<PlaceBetResult, { kind: 'accepted' }>,
): OpenBet {
  const [first] = input.selections;
  const combo = input.selections.length > 1;
  return {
    reserveId: result.reserveId,
    matchId: input.matchId,
    ...(combo || first?.eventName === undefined ? {} : { matchName: first.eventName }),
    stake: input.stake,
    potentialPayout: result.potentialPayout,
    ticket: result.ticket,
    selections: input.selections.map(
      ({ eventId, eventName, market, selectionId, label, odds }) => ({
        ...(combo ? { eventId } : {}),
        ...(combo && eventName !== undefined ? { eventName } : {}),
        market,
        selectionId,
        label,
        odds,
      }),
    ),
  };
}

/** Place bet: the balance is refetched after every outcome, accepted or not. */
export function usePlaceBet(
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
        useOpenBetsStore.getState().add(openBetOf(input, result));
        useSlipStore.getState().clear();
      }
      // A refusal may mean the match moved: read it again so the slip says what changed (T68).
      await Promise.all([
        ...(result.kind === 'rejected'
          ? input.selections.map(({ eventId }) =>
              queryClient.invalidateQueries({ queryKey: bettingKeys.match(eventId) }),
            )
          : []),
        queryClient.invalidateQueries({ queryKey: bettingKeys.wallet }),
        queryClient.invalidateQueries({ queryKey: bettingKeys.bets }),
      ]);
      onDone(result);
    },
  });
}

/** Finish match: settles the open bets of the match (or matches), then refreshes the balance. */
export function useFinishMatch(
  groupKey: string,
  onDone: () => void,
): UseMutationResult<Awaited<ReturnType<typeof settleOpenBets>>, Error, void> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => settleOpenBets(groupKey, useOpenBetsStore.getState().bets),
    onSuccess: async (settled) => {
      // Only what was sent: a bet accepted on this group meanwhile is still open (T142).
      useOpenBetsStore.getState().remove(settled?.reserveIds ?? []);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bettingKeys.wallet }),
        queryClient.invalidateQueries({ queryKey: bettingKeys.bets }),
      ]);
      onDone();
    },
  });
}
