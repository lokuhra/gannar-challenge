'use client';

import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { bettingKeys } from '../betting/use-betting';
import { playerAuthApi, type PlayerSession } from './player-auth-api';

/** Login: the session query takes the player the server answered with, and the wallet is read again. */
export function useLogin(): UseMutationResult<
  PlayerSession,
  Error,
  { username: string; password: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: playerAuthApi.login,
    onSuccess: async (session) => {
      queryClient.setQueryData(bettingKeys.session, session);
      await queryClient.invalidateQueries({ queryKey: bettingKeys.wallet });
    },
  });
}
