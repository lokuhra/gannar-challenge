// What each API replica was doing while a chaos event ran (T17): its in-flight requests, the pool
// queue and the load-shed counter, scraped from the replica's own /metrics every 500 ms. It lets the
// report say whether a failed request was shed by a survivor or lost with the killed replica.
import { REPLICA_URLS, sleep, sqlJson } from './stack.ts';

export interface ReplicaSample {
  /** ms since the run started. */
  readonly atMs: number;
  /** 1-based, same order as REPLICA_URLS. */
  readonly replica: number;
  readonly inFlight: number;
  /** Requests waiting for a pool connection (the load-shed trigger is above LOAD_SHED_QUEUE). */
  readonly waiting: number;
  /** gannar_requests_shed_total since the replica started. */
  readonly shed: number;
}

export interface ReplicaMetrics {
  readonly inFlight: number;
  readonly waiting: number;
  readonly shed: number;
}

export function parseReplicaMetrics(text: string): ReplicaMetrics {
  const value = (pattern: RegExp): number => Number(pattern.exec(text)?.[1] ?? 0);
  return {
    inFlight: value(/^gannar_http_in_flight_requests\s+(\d+)/m),
    waiting: value(/^gannar_db_pool_connections\{state="waiting"\}\s+(\d+)/m),
    shed: value(/^gannar_requests_shed_total\s+(\d+)/m),
  };
}

export interface ShedSecond {
  readonly second: number;
  /** Requests shed in that second, one entry per replica. */
  readonly shed: number[];
  readonly maxWaiting: number;
}

/** Seconds in which some replica shed load: how much each shed and the peak pool queue. */
export function shedPerSecond(samples: readonly ReplicaSample[]): ShedSecond[] {
  const replicas = Math.max(0, ...samples.map((s) => s.replica));
  const bySecond = new Map<number, { shed: number[]; maxWaiting: number }>();
  const entry = (second: number): { shed: number[]; maxWaiting: number } => {
    const found = bySecond.get(second) ?? {
      shed: Array.from({ length: replicas }, () => 0),
      maxWaiting: 0,
    };
    bySecond.set(second, found);
    return found;
  };
  for (let replica = 1; replica <= replicas; replica += 1) {
    const own = samples.filter((s) => s.replica === replica).sort((a, b) => a.atMs - b.atMs);
    for (const [index, current] of own.entries()) {
      const bucket = entry(Math.floor(current.atMs / 1000));
      bucket.maxWaiting = Math.max(bucket.maxWaiting, current.waiting);
      const previous = own[index - 1];
      if (previous === undefined) continue;
      // The counter starts again at 0 when the replica restarts.
      bucket.shed[replica - 1] =
        (bucket.shed[replica - 1] ?? 0) +
        (current.shed >= previous.shed ? current.shed - previous.shed : current.shed);
    }
  }
  return [...bySecond]
    .filter(([, bucket]) => bucket.shed.some((n) => n > 0))
    .sort((a, b) => a[0] - b[0])
    .map(([second, bucket]) => ({ second, ...bucket }));
}

/** Scrapes every replica every `everyMs` until `signal` is aborted; a dead replica is skipped. */
export async function sampleReplicas(
  samples: ReplicaSample[],
  clock: () => number,
  signal: AbortSignal,
  everyMs = 500,
): Promise<void> {
  while (!signal.aborted) {
    const at = clock();
    await Promise.all(
      REPLICA_URLS.map(async (url, index) => {
        try {
          const text = await fetch(`${url}/metrics`, { signal: AbortSignal.timeout(1_000) }).then(
            (response) => response.text(),
          );
          samples.push({ atMs: at, replica: index + 1, ...parseReplicaMetrics(text) });
        } catch {
          // Down or too busy to answer: no sample, which is itself the finding.
        }
      }),
    );
    await sleep(Math.max(0, everyMs - (clock() - at)));
  }
}

/** Active backends of the database by what they wait for, once a second (`''` is on CPU). */
export interface PostgresSample {
  readonly atMs: number;
  readonly waits: Record<string, number>;
}

export async function samplePostgres(
  samples: PostgresSample[],
  clock: () => number,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    const at = clock();
    try {
      const waits = await sqlJson<Record<string, number> | null>(
        `SELECT coalesce(json_object_agg(w, n), '{}'::json) FROM (SELECT coalesce(wait_event_type, 'cpu')
         || coalesce(':' || wait_event, '') AS w, count(*) AS n FROM pg_stat_activity
         WHERE state = 'active' AND backend_type = 'client backend' AND pid <> pg_backend_pid() GROUP BY 1) t`.replace(
          /\s+/g,
          ' ',
        ),
      );
      samples.push({ atMs: at, waits: waits ?? {} });
    } catch {
      // Postgres down: no sample.
    }
    await sleep(Math.max(0, 1_000 - (clock() - at)));
  }
}
