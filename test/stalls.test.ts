import { describe, expect, it } from 'vitest';
import { analyse, type K6Row } from '../loadtest/stalls/correlate.ts';
import { addSample, emptyK6Seconds } from '../loadtest/stalls/k6-csv.ts';
import {
  parseMetrics,
  parsePgLine,
  parsePgLogLine,
  parseVmBlock,
  toRates,
} from '../loadtest/stalls/parse.ts';
import { renderReport } from '../loadtest/stalls/report.ts';

describe('k6 CSV samples', () => {
  it('groups reserve latency, drops and VUs by second', () => {
    const seconds = emptyK6Seconds();
    addSample(seconds, 'http_req_duration,100,12.5,,,,,endpoint=reserve');
    addSample(seconds, 'http_req_duration,100,900,,,,,endpoint=settle');
    addSample(seconds, 'dropped_iterations,100,2,');
    addSample(seconds, 'vus,101,7,');
    expect(seconds.get(100)).toMatchObject({ requests: 1, dropped: 2, latencies: [12.5] });
    expect(seconds.get(101)?.vus).toBe(7);
  });
});

describe('PostgreSQL samples', () => {
  it('reads a psql sample line and ignores anything else', () => {
    const line = JSON.stringify({
      t: 100.4,
      gauges: { 'wait.LWLock.WALWrite': 3 },
      counters: { 'wal.bytes': '2048' },
      blockers: ['2x SELECT 1'],
    });
    expect(parsePgLine(line)).toEqual({
      t: 100.4,
      gauges: { 'wait.LWLock.WALWrite': 3 },
      counters: { 'wal.bytes': 2048 },
      notes: ['2x SELECT 1'],
    });
    expect(parsePgLine('Sat 20 Dec (every 1s)')).toBeUndefined();
    expect(parsePgLine('{broken')).toBeUndefined();
  });
});

describe('VM and API samples', () => {
  it('reads pressure, CPU, memory and cgroups from a VM block', () => {
    const block = [
      '@t 100.25',
      '@f /proc/pressure/cpu',
      'some avg10=1.00 avg60=1.00 avg300=1.00 total=5000',
      'full avg10=0.00 avg60=0.00 avg300=0.00 total=10',
      '@f /proc/stat',
      'cpu  10 0 20 70 5 0 3 1 0 0',
      'cpu0 10 0 20 70 5 0 3 1 0 0',
      'procs_running 4',
      '@f /proc/meminfo',
      'MemAvailable:    2048 kB',
      'Dirty:            512 kB',
      '@f /cg/docker/abc123/cpu.stat',
      'usage_usec 900',
      'throttled_usec 0',
      '@f /cg/docker/abc123/memory.current',
      '1048576',
      '@f /cg/docker/abc123/io.pressure',
      'some avg10=0.00 avg60=0.00 avg300=0.00 total=77',
      '@f /cg/docker/unknown/memory.current',
      '5',
    ].join('\n');
    const sample = parseVmBlock(block, new Map([['abc123', 'api-1']]));
    expect(sample?.t).toBe(100.25);
    expect(sample?.counters).toMatchObject({
      'vm.psi.cpu.some': 5000,
      'vm.psi.cpu.full': 10,
      'vm.cpu.busy': 34,
      'vm.cpu.total': 109,
      'ct.api-1.cpu_usec': 900,
      'ct.api-1.throttled_usec': 0,
      'ct.api-1.psi.io.some': 77,
    });
    expect(sample?.gauges).toMatchObject({
      'vm.procs_running': 4,
      'vm.mem_available_mb': 2,
      'vm.dirty_mb': 0.5,
      'ct.api-1.mem_mb': 1,
    });
    expect(Object.keys(sample?.gauges ?? {}).some((key) => key.includes('unknown'))).toBe(false);
  });

  it('reads the pool, in-flight, shed and HTTP totals of one replica', () => {
    const text = [
      '# TYPE gannar_db_pool_connections gauge',
      'gannar_db_pool_connections{state="waiting"} 12',
      'gannar_http_in_flight_requests 30',
      'gannar_requests_shed_total 2',
      'gannar_http_request_duration_seconds_count{method="POST",route="/reserve",status="200"} 5',
      'gannar_http_request_duration_seconds_count{method="POST",route="/settle",status="200"} 7',
      'gannar_http_request_duration_seconds_sum{method="POST",route="/reserve",status="200"} 0.5',
    ].join('\n');
    expect(parseMetrics(text, 'api-1')).toEqual({
      gauges: { 'api-1.pool.waiting': 12, 'api-1.in_flight': 30 },
      counters: { 'api-1.shed': 2, 'api-1.http.count': 12, 'api-1.http.seconds': 0.5 },
    });
  });
});

describe('server log and rates', () => {
  it('keeps checkpoint and autovacuum lines of the server log with their time', () => {
    const line =
      '2026-12-20T10:00:01.5Z 2026-12-20 10:00:01.500 UTC [27] LOG:  checkpoint starting: wal';
    expect(parsePgLogLine(line)).toEqual({
      t: Date.parse('2026-12-20T10:00:01.5Z') / 1000,
      text: 'LOG:  checkpoint starting: wal',
    });
    expect(parsePgLogLine('2026-12-20T10:00:02Z LOG:  connection received')).toBeUndefined();
  });

  it('turns cumulative counters into per-second rates and records the sampling gap', () => {
    const rates = toRates([
      { t: 10, gauges: { g: 1 }, counters: { c: 100 } },
      { t: 13, gauges: { g: 2 }, counters: { c: 160 } },
      { t: 14, gauges: {}, counters: { c: 5 } },
    ]);
    expect(rates.map((sample) => sample.t)).toEqual([13, 14]);
    expect(rates[0]?.values).toEqual({ g: 2, c: 20, gap_s: 3 });
    // A counter that goes back (reset, restarted replica) is left out rather than shown negative.
    expect(rates[1]?.values).toEqual({ gap_s: 1 });
  });
});

function k6Row(t: number, p99: number, requests = 1000): K6Row {
  return { t, requests, dropped: 0, p50: 8, p99, max: p99, vus: 10 };
}

/** 30 s of load at 100..129 with a stall at 115..117, announced by checkpoint writes at 114. */
function stallInput(): Parameters<typeof analyse>[0] {
  const k6 = Array.from({ length: 30 }, (_, i) => k6Row(100 + i, i >= 15 && i < 18 ? 900 : 20));
  const pg = Array.from({ length: 30 }, (_, i) => ({
    t: 100 + i + 0.3,
    values: {
      'wait.LWLock.WALWrite': i >= 15 && i < 18 ? 40 : 1,
      'checkpoint.buffers_written': i === 14 ? 5000 : 0,
      flat: 7,
      ...(i === 16 ? { 'wait.Lock.tuple': 9 } : {}),
    },
  }));
  return {
    k6,
    sources: { pg },
    events: [{ t: 114.2, text: 'LOG:  checkpoint starting: wal' }],
    notes: [{ t: 116.3, text: '9x SELECT wallet_reserve' }],
    options: { slowMs: 300, warmupSeconds: 2 },
  };
}

describe('correlation', () => {
  it('lists the slow seconds as episodes and ranks what differs in them', () => {
    const result = analyse(stallInput());
    expect(result.slow.map((row) => row.t)).toEqual([115, 116, 117]);
    expect(result.episodes).toEqual([{ from: 115, to: 117 }]);
    expect(result.differences[0]?.key).toBe('pg.wait.LWLock.WALWrite');
    expect(result.differences.map((d) => d.key)).not.toContain('pg.flat');
    // Present in one second only: 0 in the other seconds its source reported.
    const tuple = result.differences.find((d) => d.key === 'pg.wait.Lock.tuple');
    expect(tuple).toMatchObject({ normal: 0, slow: 3 });
    // What moves before the stall is kept apart from what moves during it.
    const writes = result.differences.find((d) => d.key === 'pg.checkpoint.buffers_written');
    expect(writes?.before).toBeGreaterThan(writes?.slow ?? Number.POSITIVE_INFINITY);
  });

  it('counts dropped iterations and a second without requests as slow, not the warm-up', () => {
    const k6 = Array.from({ length: 12 }, (_, i) => k6Row(100 + i, i === 0 ? 2000 : 20));
    k6[5] = { ...k6Row(105, 20), dropped: 3 };
    k6[8] = k6Row(108, 0, 0);
    const result = analyse({
      k6,
      sources: {},
      events: [],
      notes: [],
      options: { slowMs: 300, warmupSeconds: 2 },
    });
    expect(result.slow.map((row) => row.t)).toEqual([105, 108]);
  });

  it('writes a report naming the slow seconds, the differences and the server events', () => {
    const report = renderReport(analyse(stallInput()));
    expect(report).toContain('Slow seconds: 3 of 28');
    expect(report).toContain('pg.wait.LWLock.WALWrite');
    expect(report).toContain('checkpoint starting');
    expect(report).toContain('9x SELECT wallet_reserve');
    expect(report).toContain('Samples received: pg 30');
  });

  it('says so when no second is slow', () => {
    const input = stallInput();
    input.options.slowMs = 5000;
    expect(renderReport(analyse(input))).toContain('No slow second');
  });
});
