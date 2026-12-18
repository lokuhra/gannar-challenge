'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useSessionPlayer } from '../betting/use-betting';
import { loginUrl } from './next-path';

/**
 * Anonymous visitors browse freely; picking an odd or placing a bet needs a session. `requireLogin()` returns
 * true when the player may go on, otherwise sends them to the login page and back to this page afterwards.
 */
export function useLoginGate(): () => boolean {
  const session = useSessionPlayer();
  const router = useRouter();
  const pathname = usePathname();
  return () => {
    if (session.data !== null) return true;
    router.push(loginUrl(pathname));
    return false;
  };
}
