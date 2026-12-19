'use client';

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  DecisionSummarySchema,
  OverviewSchema,
  type DecisionDetail,
  type DecisionSummary,
  type LevelOverrideRequest,
  type Operator,
  type OperationsView,
  type Overview,
  type PlayerRiskDetail,
  type PlayerRiskSummary,
  type PublishRuleSetRequest,
  type RuleChange,
  type RuleSetVersion,
} from 'contracts';
import {
  backofficeApi,
  type DecisionFilters,
  type Page,
  type PlayerFilters,
} from './backoffice-api';

export const backofficeKeys = {
  me: ['bo', 'me'] as const,
  overview: ['bo', 'overview'] as const,
  operations: ['bo', 'operations'] as const,
  players: (filters: PlayerFilters) => ['bo', 'players', filters] as const,
  player: (playerId: string) => ['bo', 'player', playerId] as const,
  decisions: (filters: DecisionFilters) => ['bo', 'decisions', filters] as const,
  decision: (decisionId: string) => ['bo', 'decision', decisionId] as const,
  activeRules: ['bo', 'rules', 'active'] as const,
  ruleChanges: ['bo', 'rules', 'history'] as const,
};

/** The signed-in operator; its role decides whether edit controls exist at all. */
export function useMe(): UseQueryResult<Operator> {
  return useQuery({ queryKey: backofficeKeys.me, queryFn: backofficeApi.me, staleTime: 60_000 });
}

/** True only once the API confirmed the operator role: deny by default while loading or on error. */
export function useCanEdit(): boolean {
  const me = useMe();
  return me.data?.role === 'operator';
}

function usePagedQuery<T, F>(
  key: readonly unknown[],
  fetchPage: (filters: F, cursor?: string) => Promise<Page<T>>,
  filters: F,
): UseInfiniteQueryResult<InfiniteData<Page<T>>> {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fetchPage(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function flatten<T>(data: InfiniteData<Page<T>> | undefined): T[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

export function usePlayers(
  filters: PlayerFilters,
): UseInfiniteQueryResult<InfiniteData<Page<PlayerRiskSummary>>> {
  return usePagedQuery(backofficeKeys.players(filters), backofficeApi.listPlayers, filters);
}

export function usePlayer(playerId: string): UseQueryResult<PlayerRiskDetail> {
  return useQuery({
    queryKey: backofficeKeys.player(playerId),
    queryFn: () => backofficeApi.getPlayer(playerId),
  });
}

export function useSetLevelOverride(
  playerId: string,
): UseMutationResult<PlayerRiskDetail, Error, LevelOverrideRequest> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: LevelOverrideRequest) => backofficeApi.setLevelOverride(playerId, body),
    onSuccess: async (detail) => {
      queryClient.setQueryData(backofficeKeys.player(playerId), detail);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['bo', 'players'] }),
        queryClient.invalidateQueries({ queryKey: backofficeKeys.ruleChanges }),
      ]);
    },
  });
}

export function useDecisions(
  filters: DecisionFilters,
): UseInfiniteQueryResult<InfiniteData<Page<DecisionSummary>>> {
  return usePagedQuery(backofficeKeys.decisions(filters), backofficeApi.listDecisions, filters);
}

export function useDecision(decisionId: string | null): UseQueryResult<DecisionDetail> {
  return useQuery({
    queryKey: backofficeKeys.decision(decisionId ?? ''),
    queryFn: () => backofficeApi.getDecision(decisionId ?? ''),
    enabled: decisionId !== null,
  });
}

export function useActiveRules(): UseQueryResult<RuleSetVersion> {
  return useQuery({ queryKey: backofficeKeys.activeRules, queryFn: backofficeApi.activeRules });
}

export function useRuleChanges(): UseInfiniteQueryResult<InfiniteData<Page<RuleChange>>> {
  return useInfiniteQuery({
    queryKey: backofficeKeys.ruleChanges,
    queryFn: ({ pageParam }) => backofficeApi.listRuleChanges(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function usePublishRules(): UseMutationResult<RuleSetVersion, Error, PublishRuleSetRequest> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: backofficeApi.publishRules,
    onSuccess: async (version) => {
      queryClient.setQueryData(backofficeKeys.activeRules, version);
      await queryClient.invalidateQueries({ queryKey: backofficeKeys.ruleChanges });
    },
  });
}

export const STREAM_PATH = '/api/backoffice/stream';
const LIVE_DECISIONS_LIMIT = 10;
const POLL_MS = 5_000;

/**
 * Overview figures: one fetch, then the SSE stream keeps them current. Every stream message is
 * parsed with the contract schema (a malformed one is dropped); a 5 s poll covers a dropped stream.
 */
export function useOverview(): {
  query: UseQueryResult<Overview>;
  liveDecisions: DecisionSummary[];
} {
  const queryClient = useQueryClient();
  const [liveDecisions, setLiveDecisions] = useState<DecisionSummary[]>([]);
  const query = useQuery({
    queryKey: backofficeKeys.overview,
    queryFn: backofficeApi.overview,
    refetchInterval: POLL_MS,
  });

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource(STREAM_PATH);
    const onOverview = (event: MessageEvent<string>): void => {
      const parsed = OverviewSchema.safeParse(safeJson(event.data));
      if (parsed.success) queryClient.setQueryData(backofficeKeys.overview, parsed.data);
    };
    const onDecision = (event: MessageEvent<string>): void => {
      const parsed = DecisionSummarySchema.safeParse(safeJson(event.data));
      if (parsed.success) {
        setLiveDecisions((current) => [parsed.data, ...current].slice(0, LIVE_DECISIONS_LIMIT));
      }
    };
    source.addEventListener('overview', onOverview);
    source.addEventListener('decision', onDecision);
    return () => {
      source.close();
    };
  }, [queryClient]);

  return { query, liveDecisions };
}

/** Live operations: polled every few seconds, paused while the tab is hidden (T64). */
export function useOperations(): UseQueryResult<OperationsView> {
  return useQuery({
    queryKey: backofficeKeys.operations,
    queryFn: backofficeApi.operations,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
