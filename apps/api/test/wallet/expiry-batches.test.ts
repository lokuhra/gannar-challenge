import { describe, expect, it } from 'vitest';
import { EXPIRY_BATCH_SIZE, EXPIRY_PAUSE_MS, ExpiryJob } from '../../src/wallet/expiry.job';
import type { ExpiryRepository } from '../../src/wallet/expiry.repository';

// T18 (D118): one expiry transaction locks every wallet and event-liability row of its batch until
// it commits, so the batch is small and one run drains the backlog in several short transactions.

/** A repository with `backlog` expired holds that records the batch size of every call. */
function fakeRepository(backlog: number): { repository: ExpiryRepository; batches: number[] } {
  let left = backlog;
  const batches: number[] = [];
  const repository = {
    expireHolds(batchSize: number): Promise<number> {
      batches.push(batchSize);
      const expired = Math.min(batchSize, left);
      left -= expired;
      return Promise.resolve(expired);
    },
    expireInbox(): Promise<number> {
      return Promise.resolve(0);
    },
    // T97: the job works through the single-expirer session; here this replica always holds it.
    runAsExpirer<T>(_idleTimeoutMs: number, work: (batches: unknown) => Promise<T>): Promise<T> {
      return work(repository);
    },
  } as unknown as ExpiryRepository;
  return { repository, batches };
}

describe('T18: expiry drains its backlog in short transactions', () => {
  it('keeps each transaction to a small batch (lock hold time of the job)', () => {
    expect(EXPIRY_BATCH_SIZE).toBeLessThanOrEqual(50);
  });

  it('one run expires a backlog larger than one batch, batch by batch', async () => {
    const backlog = EXPIRY_BATCH_SIZE * 3 + 7;
    const { repository, batches } = fakeRepository(backlog);
    const run = await new ExpiryJob(repository).runOnce();
    expect(run.expiredHolds).toBe(backlog);
    expect(batches.every((size) => size === EXPIRY_BATCH_SIZE)).toBe(true);
    expect(batches).toHaveLength(4);
  });

  it('stops after the first short batch (nothing left to expire)', async () => {
    const { repository, batches } = fakeRepository(3);
    const run = await new ExpiryJob(repository).runOnce();
    expect(run.expiredHolds).toBe(3);
    expect(batches).toHaveLength(1);
  });

  it('T97: pauses after each full batch and not after the short one', async () => {
    const { repository } = fakeRepository(EXPIRY_BATCH_SIZE * 2 + 1);
    const pauses: number[] = [];
    const job = new ExpiryJob(repository, {
      sleep: (milliseconds: number) => {
        pauses.push(milliseconds);
        return Promise.resolve();
      },
    });
    await job.runOnce();
    expect(pauses).toEqual([EXPIRY_PAUSE_MS, EXPIRY_PAUSE_MS]);
  });

  it('T97: a backlog larger than one run drains over the next runs', async () => {
    const { repository } = fakeRepository(EXPIRY_BATCH_SIZE * 200);
    const job = new ExpiryJob(repository, { sleep: () => Promise.resolve() });
    let expired = 0;
    for (let run = 0; run < 3; run += 1) expired += (await job.runOnce()).expiredHolds;
    expect(expired).toBe(EXPIRY_BATCH_SIZE * 200);
  });

  it('bounds one run so a huge backlog cannot keep the job busy forever', async () => {
    const { repository, batches } = fakeRepository(1_000_000);
    await new ExpiryJob(repository).runOnce();
    expect(batches.length).toBeLessThanOrEqual(100);
  });
});
