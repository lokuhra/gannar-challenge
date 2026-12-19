import type { MatchPhase } from './enums';

/**
 * The accelerated match clock (T67, D146). A demo match lasts 30 real minutes: the first half
 * 13.5 minutes, half-time 3, the second half 13.5. The match clock runs `MATCH_CLOCK_SPEED` match
 * seconds per real second (45 match minutes in 13.5 real minutes), so one match minute is 18 real
 * seconds. After the final whistle the match stays visible as full time for two minutes, then it
 * is finished: no longer listed live, no market is offered. The server and the front share this
 * file, so the clock the player sees ticks exactly as the server computes it.
 */

export const MATCH_CLOCK_SPEED = 10 / 3;
export const HALF_REAL_MS = 810_000;
export const HALF_TIME_REAL_MS = 180_000;
export const FULL_TIME_WINDOW_MS = 120_000;
export const MATCH_REAL_MS = 2 * HALF_REAL_MS + HALF_TIME_REAL_MS;
const HALF_MATCH_SECONDS = 2700;


export interface MatchClock {
  readonly phase: MatchPhase;
  /** Seconds of match time, 0..5400. Frozen at half-time (2700) and at full time (5400). */
  readonly elapsedSeconds: number;
  /** False before kickoff, at half-time and at full time. */
  readonly running: boolean;
  /** Full time and past its two-minute window: the match is over and nothing is offered. */
  readonly isFinished: boolean;
}

/** The clock of a match that kicked off at `kickoffMs`, at `nowMs`. */
export function clockAt(kickoffMs: number, nowMs: number): MatchClock {
  const since = nowMs - kickoffMs;
  if (since < 0) return { phase: 'PRE', elapsedSeconds: 0, running: false, isFinished: false };
  if (since < HALF_REAL_MS) {
    return phaseOf('1H', (since * MATCH_CLOCK_SPEED) / 1000, true);
  }
  if (since < HALF_REAL_MS + HALF_TIME_REAL_MS) {
    return phaseOf('HT', HALF_MATCH_SECONDS, false);
  }
  const intoSecond = since - HALF_REAL_MS - HALF_TIME_REAL_MS;
  if (intoSecond < HALF_REAL_MS) {
    return phaseOf('2H', HALF_MATCH_SECONDS + (intoSecond * MATCH_CLOCK_SPEED) / 1000, true);
  }
  return {
    phase: 'FT',
    elapsedSeconds: 2 * HALF_MATCH_SECONDS,
    running: false,
    isFinished: since >= MATCH_REAL_MS + FULL_TIME_WINDOW_MS,
  };
}

function phaseOf(phase: MatchPhase, elapsedSeconds: number, running: boolean): MatchClock {
  return { phase, elapsedSeconds: Math.floor(elapsedSeconds), running, isFinished: false };
}

/** The match minute shown on the clock: 1..45 in the first half, 46..90 in the second. */
export function matchMinute(clock: MatchClock): number {
  if (clock.phase === 'PRE') return 0;
  if (clock.phase === 'HT') return 45;
  return Math.min(90, Math.floor(clock.elapsedSeconds / 60) + 1);
}

/** The real time (ms since epoch) at which the match clock reaches `matchSecond`. */
export function realTimeOfMatchSecond(kickoffMs: number, matchSecond: number): number {
  const real = (matchSecond * 1000) / MATCH_CLOCK_SPEED;
  return matchSecond < HALF_MATCH_SECONDS
    ? kickoffMs + real
    : kickoffMs + real + HALF_TIME_REAL_MS;
}
