import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

const INSERT_DECISION = `INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level,
                           score, explanation, rule_set_version, request_count, timings)
                         VALUES ($1, 'risk-p', $2, $3::reason_code[], 'LOW', 0, '{}', 1, 1, '{}')`;

beforeAll(async () => {
  await createPlayer(db.pool, 'risk-p', 1_000n);
});

describe('decisions', () => {
  it('stores one decision per reserveId', async () => {
    await db.pool.query(INSERT_DECISION, ['d-1', 'ACCEPTED', []]);
    await expect(db.pool.query(INSERT_DECISION, ['d-1', 'ACCEPTED', []])).rejects.toMatchObject({
      code: PG.uniqueViolation,
    });
  });

  it('requires reason codes on a rejection and none on an acceptance', async () => {
    await expect(db.pool.query(INSERT_DECISION, ['d-2', 'REJECTED', []])).rejects.toMatchObject({
      code: PG.checkViolation,
    });
    await expect(
      db.pool.query(INSERT_DECISION, ['d-3', 'ACCEPTED', ['STAKE_ABOVE_MAX']]),
    ).rejects.toMatchObject({ code: PG.checkViolation });
    await db.pool.query(INSERT_DECISION, [
      'd-4',
      'REJECTED',
      ['STAKE_ABOVE_MAX', 'VELOCITY_LIMIT'],
    ]);
  });

  it('rejects an unknown reason code', async () => {
    await expect(
      db.pool.query(INSERT_DECISION, ['d-5', 'REJECTED', ['MADE_UP']]),
    ).rejects.toMatchObject({ code: PG.invalidTextRepresentation });
  });

  it('is append-only', async () => {
    await expect(db.pool.query('UPDATE decisions SET score = 1')).rejects.toMatchObject({
      code: PG.raiseException,
    });
    await expect(db.pool.query('DELETE FROM decisions')).rejects.toMatchObject({
      code: PG.raiseException,
    });
  });
});

describe('player risk', () => {
  it('rejects a score outside 0..100', async () => {
    await expect(
      db.pool.query("INSERT INTO player_risk (player_id, score) VALUES ('risk-p', 101)"),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });

  it('requires a reason and an actor with an override level', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO player_risk (player_id, override_level) VALUES ('risk-p', 'BLOCKED')",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
    await db.pool.query(
      `INSERT INTO player_risk (player_id, override_level, override_reason, override_by, override_at)
       VALUES ('risk-p', 'BLOCKED', 'chargeback', 'operator', now())`,
    );
  });

  it('keeps an append-only level history', async () => {
    await db.pool.query(
      `INSERT INTO player_level_history (player_id, from_level, to_level, score, cause)
       VALUES ('risk-p', 'LOW', 'MEDIUM', 30, 'SCORE')`,
    );
    await expect(db.pool.query('UPDATE player_level_history SET score = 1')).rejects.toMatchObject({
      code: PG.raiseException,
    });
  });
});
