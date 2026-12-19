'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

const wallClock = (): number => Date.now();

/**
 * `read()` in ms, refreshed every `intervalMs` while `active` (the live clock ticks; a page of pre-match rows
 * does not). `read` must be a stable function.
 */
export function useNow(active: boolean, intervalMs = 1000, read = wallClock): number {
  const [now, setNow] = useState(read);
  useEffect(() => {
    if (!active) return undefined;
    setNow(read());
    const timer = setInterval(() => {
      setNow(read());
    }, intervalMs);
    return () => {
      clearInterval(timer);
    };
  }, [active, intervalMs, read]);
  return now;
}

function onVisibility(change: () => void): () => void {
  document.addEventListener('visibilitychange', change);
  return () => {
    document.removeEventListener('visibilitychange', change);
  };
}

/** Whether the tab is in front; true on the server. */
export function useTabVisible(): boolean {
  return useSyncExternalStore(
    onVisibility,
    () => document.visibilityState !== 'hidden',
    () => true,
  );
}
