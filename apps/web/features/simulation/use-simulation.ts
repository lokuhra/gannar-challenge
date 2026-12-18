'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { StartSimulationRequest } from './limits';
import type { SimulationStatus } from './manager';
import { SIMULATION_STREAM_PATH, SimulationStatusSchema, simulationApi } from './simulation-api';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const simulationKeys = { status: ['simulation', 'status'] as const };

const POLL_MS = 3_000;

export function isLive(status: SimulationStatus | undefined): boolean {
  return status?.state === 'running' || status?.state === 'stopping';
}

/** Current run: one fetch, then the SSE stream while a run is live (a slow poll covers a dropped stream). */
export function useSimulationStatus(enabled: boolean): UseQueryResult<SimulationStatus> {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: simulationKeys.status,
    queryFn: simulationApi.status,
    enabled,
    refetchInterval: (current) => (isLive(current.state.data) ? POLL_MS : false),
  });
  const live = isLive(query.data);

  useEffect(() => {
    if (!live || typeof EventSource === 'undefined') return;
    const source = new EventSource(SIMULATION_STREAM_PATH);
    source.addEventListener('progress', (event: MessageEvent<string>) => {
      const parsed = SimulationStatusSchema.safeParse(parseJson(event.data));
      if (parsed.success) queryClient.setQueryData(simulationKeys.status, parsed.data);
    });
    return () => {
      source.close();
    };
  }, [live, queryClient]);

  return query;
}

function useStatusMutation<V>(
  mutationFn: (variables: V) => Promise<SimulationStatus>,
): UseMutationResult<SimulationStatus, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (status) => {
      queryClient.setQueryData(simulationKeys.status, status);
    },
  });
}

export function useStartSimulation(): UseMutationResult<
  SimulationStatus,
  Error,
  StartSimulationRequest
> {
  return useStatusMutation(simulationApi.start);
}

export function useStopSimulation(): UseMutationResult<SimulationStatus, Error, void> {
  return useStatusMutation(() => simulationApi.stop());
}
