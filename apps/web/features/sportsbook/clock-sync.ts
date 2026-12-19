import type { ClockPhase } from './model';

/**
 * The live clock on the browser's own monotonic clock (T100): when each server state arrived, and what each
 * match last showed. Module state, so the list rows and the event page agree and a remounted row keeps going.
 */

/** A poll that lands this far behind what is shown is network jitter (9 real seconds); more is the server. */
const JITTER_SECONDS = 30;
/** States older than this many polls are of no use. */
const KEPT_STATES = 50;

const arrivals = new Map<string, number>();
const shown = new Map<string, { phase: ClockPhase; seconds: number }>();

export const monotonicNow = (): number => performance.now();

/** When the state computed at `asOf` arrived: the first call wins, so call it as soon as it is fetched. */
export function receivedAt(asOf: string): number {
  const known = arrivals.get(asOf);
  if (known !== undefined) return known;
  const now = monotonicNow();
  arrivals.set(asOf, now);
  const [oldest] = arrivals.keys();
  if (arrivals.size > KEPT_STATES && oldest !== undefined) arrivals.delete(oldest);
  return now;
}

/** The seconds to show: never behind what this match showed in the same phase, unless the gap is not jitter. */
export function holdSeconds(match: string, phase: ClockPhase, seconds: number): number {
  const last = shown.get(match);
  const held =
    last?.phase === phase && last.seconds - seconds > 0 && last.seconds - seconds <= JITTER_SECONDS
      ? last.seconds
      : seconds;
  shown.set(match, { phase, seconds: held });
  return held;
}

/** Tests only. */
export function resetClockSync(): void {
  arrivals.clear();
  shown.clear();
}
