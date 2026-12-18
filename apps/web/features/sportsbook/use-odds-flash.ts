'use client';

import { useEffect, useRef, useState } from 'react';

export type OddsFlash = 'up' | 'down' | null;

/** How long an odds change stays highlighted. */
export const FLASH_MS = 1500;

/**
 * Says whether a price just went up or down, for `FLASH_MS` after the change (T67). The first value and an
 * unchanged value flash nothing, so a page that loads or refetches the same prices stays still.
 */
export function useOddsFlash(odds: string): OddsFlash {
  const previous = useRef(odds);
  const [flash, setFlash] = useState<OddsFlash>(null);
  useEffect(() => {
    if (previous.current === odds) return undefined;
    setFlash(Number(odds) > Number(previous.current) ? 'up' : 'down');
    previous.current = odds;
    const timer = setTimeout(() => {
      setFlash(null);
    }, FLASH_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [odds]);
  return flash;
}
