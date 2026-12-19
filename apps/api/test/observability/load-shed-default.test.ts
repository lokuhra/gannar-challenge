import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/app-config';

// T58: with one of three replicas down, a stall of about a second on the database (a slow WAL
// write) puts a little over 100 requests in a survivor's queue; they drain well within the latency
// budget, so shedding them turned a short stall into 503s.
describe('the load-shedding threshold', () => {
  it('lets a survivor queue 300 requests before it sheds', () => {
    expect(loadAppConfig({ DATABASE_URL: 'postgres://x@localhost/x' }).loadShedQueue).toBe(300);
  });
});
