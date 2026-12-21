import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { reserve, reserveRequest, reserveServiceFor, selection } from '../wallet/reserve-helpers';

// T164 (D182): a live side priced under the live floor of the active rule set is refused by the
// backend (ODDS_OUT_OF_RANGE), whatever the front shows; pre-match follows the base limit.
const db = useTestDatabase();
const SCRIPT = path.join(__dirname, '../../db/ops/live-min-odds.sql');
const BALANCE = 100_000n; // 1,000.00
let sequence = 0;

async function activeVersion(): Promise<number> {
  const { rows } = await db.pool.query<{ version: number }>('SELECT version FROM active_rule_set');
  return rows[0]?.version ?? 0;
}

interface Attempt {
  response: Awaited<ReturnType<typeof reserve>>;
  checks: unknown[];
  wallet: { balance: string; held: string } | undefined;
}

async function attempt(odds: string, isLive: boolean): Promise<Attempt> {
  sequence += 1;
  const playerId = `cm-${String(sequence)}`;
  await createPlayer(db.pool, playerId, BALANCE);
  const request = reserveRequest({
    playerId,
    stake: '10.00',
    selections: [selection(`CM-${String(sequence)}`, odds, { isLive })],
  });
  const response = await reserve(reserveServiceFor(db.pool, await activeVersion()), request);
  const { rows } = await db.pool.query<{ explanation: { limitChecks: unknown[] } }>(
    'SELECT explanation FROM decisions WHERE reserve_id = $1',
    [request.reserveId],
  );
  const wallet = await db.pool.query<{ balance: string; held: string }>(
    'SELECT balance, held FROM wallets WHERE player_id = $1',
    [playerId],
  );
  return { response, checks: rows[0]?.explanation.limitChecks ?? [], wallet: wallet.rows[0] };
}

describe('T164 live floor of the active rule set', () => {
  it('v1 has no live floor: the script publishes it as an audited version, and only once', async () => {
    const before = await activeVersion();
    await db.pool.query(readFileSync(SCRIPT, 'utf8'));
    expect(await activeVersion()).toBe(before + 1);
    await db.pool.query(readFileSync(SCRIPT, 'utf8'));
    expect(await activeVersion()).toBe(before + 1);
    const { rows } = await db.pool.query<{
      diff: unknown;
      rules: { limits: { minOdds: unknown } };
    }>(
      `SELECT a.diff, s.rules FROM rule_audit a JOIN rule_sets s ON s.version = a.to_version
       WHERE a.to_version = $1`,
      [before + 1],
    );
    expect(rows[0]?.diff).toEqual([{ path: 'limits.minOdds.live', before: null, after: '1.05' }]);
    expect(rows[0]?.rules.limits.minOdds).toEqual({ base: '1.01', live: '1.05' });
  });

  it('rejects a live selection under the floor with the compared values, balance intact', async () => {
    const { response, checks, wallet } = await attempt('1.04', true);
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_OUT_OF_RANGE']);
    expect(checks).toContainEqual({
      code: 'ODDS_OUT_OF_RANGE',
      value: '1.04',
      limit: '1.05',
      isPassed: false,
    });
    expect(wallet).toEqual({ balance: '100000', held: '0' });
  });

  it('accepts a live selection at the floor and above it', async () => {
    expect((await attempt('1.05', true)).response.decision).toBe('ACCEPTED');
    expect((await attempt('1.06', true)).response.decision).toBe('ACCEPTED');
  });

  it('a pre-match selection at the same price follows the base limit', async () => {
    const { response, checks } = await attempt('1.04', false);
    expect(response.decision).toBe('ACCEPTED');
    expect(checks).toContainEqual({
      code: 'ODDS_OUT_OF_RANGE',
      value: '1.04',
      limit: '1.01',
      isPassed: true,
    });
  });
});

describe('T164b mixed accumulator under the live floor', () => {
  it('a mixed accumulator is refused for its pre-match leg too: the live floor applies to the whole bet', async () => {
    // Stricter by design (D182): the rule has one minimum per bet, taken from `live` as soon as one leg is live.
    sequence += 1;
    const playerId = `cm-${String(sequence)}`;
    await createPlayer(db.pool, playerId, BALANCE);
    const request = reserveRequest({
      playerId,
      stake: '10.00',
      selections: [
        selection(`CM-${String(sequence)}-A`, '1.03', { isLive: false }),
        selection(`CM-${String(sequence)}-B`, '1.50', { isLive: true }),
      ],
    });
    const response = await reserve(reserveServiceFor(db.pool, await activeVersion()), request);
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['ODDS_OUT_OF_RANGE']);
    const { rows } = await db.pool.query<{ explanation: { limitChecks: unknown[] } }>(
      'SELECT explanation FROM decisions WHERE reserve_id = $1',
      [request.reserveId],
    );
    expect(rows[0]?.explanation.limitChecks).toContainEqual({
      code: 'ODDS_OUT_OF_RANGE',
      value: '1.03',
      limit: '1.05',
      isPassed: false,
    });
  });
});
