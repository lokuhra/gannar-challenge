export interface Clock {
  /** Milliseconds on a monotonic scale. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export const realClock: Clock = {
  now: () => performance.now(),
  sleep: (ms) =>
    ms <= 0
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        }),
};

interface Sleeper {
  at: number;
  seq: number;
  resolve: () => void;
}

/**
 * Deterministic clock for tests and dry runs: time only moves when every task is waiting on a
 * sleep, then it jumps to the earliest wake-up. A run of minutes takes milliseconds.
 */
export function createVirtualClock(): Clock {
  let current = 0;
  let seq = 0;
  let pumping = false;
  const sleepers: Sleeper[] = [];

  const insert = (sleeper: Sleeper): void => {
    let low = 0;
    let high = sleepers.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const other = sleepers[mid];
      if (
        other !== undefined &&
        (other.at < sleeper.at || (other.at === sleeper.at && other.seq < sleeper.seq))
      ) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    sleepers.splice(low, 0, sleeper);
  };

  const pump = (): void => {
    if (pumping) return;
    pumping = true;
    setImmediate(() => {
      pumping = false;
      const next = sleepers.shift();
      if (!next) return;
      current = Math.max(current, next.at);
      next.resolve();
      if (sleepers.length > 0) pump();
    });
  };

  return {
    now: () => current,
    sleep: (ms) => {
      if (ms <= 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        seq += 1;
        insert({ at: current + ms, seq, resolve });
        pump();
      });
    },
  };
}
