// T17: the chaos report attributes errors to what each replica was doing at the time, from its
// /metrics. This proves the parsing and the per-second reduction.
import { describe, expect, it } from 'vitest';
import { parseReplicaMetrics, shedPerSecond, type ReplicaSample } from './replica-sampler.ts';

const TEXT = [
  '# TYPE gannar_http_in_flight_requests gauge',
  'gannar_http_in_flight_requests 7',
  'gannar_db_pool_connections{state="total"} 20',
  'gannar_db_pool_connections{state="waiting"} 130',
  'gannar_requests_shed_total 42',
].join('\n');

describe('parseReplicaMetrics', () => {
  it('reads the in-flight gauge, the pool queue and the shed counter', () => {
    expect(parseReplicaMetrics(TEXT)).toEqual({ inFlight: 7, waiting: 130, shed: 42 });
  });

  it('returns zeros for a replica that exposes none of them', () => {
    expect(parseReplicaMetrics('')).toEqual({ inFlight: 0, waiting: 0, shed: 0 });
  });
});

describe('shedPerSecond', () => {
  const sample = (atMs: number, replica: number, shed: number, waiting = 0): ReplicaSample => ({
    atMs,
    replica,
    inFlight: 1,
    waiting,
    shed,
  });

  it('reports, per second, how many requests each replica shed and its peak pool queue', () => {
    const rows = shedPerSecond([
      sample(0, 1, 10),
      sample(900, 1, 10),
      sample(1_200, 1, 50, 120),
      sample(1_700, 1, 80, 90),
      sample(2_300, 1, 80),
      sample(1_300, 2, 0),
      sample(2_300, 2, 0),
    ]);
    expect(rows).toEqual([{ second: 1, shed: [70, 0], maxWaiting: 120 }]);
  });
});
