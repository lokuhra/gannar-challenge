import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Logger, type INestApplication } from '@nestjs/common';
import { ReserveRequestSchema, type ReserveRequest } from 'contracts';
import type { PoolClient } from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { RuleSetCache } from '../rules/rule-set.cache';
import { reserveFingerprint } from '../wallet/payload-hash';
import { evaluatePureChecks } from '../wallet/reserve-checks';
import { ReserveRepository } from '../wallet/reserve.repository';
import type { ActiveRuleSet } from '../wallet/rule-set.source';

/** Rounds of the pure request path, enough for V8 to optimise it. */
const PURE_ROUNDS = 500;

/**
 * Loads relation and index metadata of the tables of the money paths into the backend. No row is
 * read, so nothing is locked.
 */
const TOUCH_TABLES_SQL = [
  'wallets',
  'bets',
  'ledger',
  'operations',
  'decisions',
  'event_liability',
  'player_risk',
  'player_level_history',
  'risk_outbox',
  'tombstones',
  'inbox_events',
]
  .map((table) => `(SELECT 1 FROM ${table} LIMIT 0)`)
  .join(' UNION ALL ');

export interface WarmUpReport {
  /** Connections that ran the rolled-back reserve. */
  readonly dryRuns: number;
  /** Connections that could not be opened or warmed. */
  readonly failures: number;
  readonly durationMs: number;
}

const logger = new Logger('WarmUp');

/** A reserve of a player that does not exist: it is decided (rejected) without any wallet row. */
function dryRunRequest(id: string): ReserveRequest {
  return ReserveRequestSchema.parse({
    reserveId: id,
    playerId: id,
    currency: 'USD',
    stake: '1.00',
    potentialPayout: '2.00',
    selections: [{ eventId: 'warm-up', market: 'Match winner', odds: '2.00', isLive: false }],
  });
}

/**
 * The reserve path on one connection, always inside a transaction that is rolled back: the session
 * compiles the functions and keeps their plans, and nothing is committed.
 */
async function dryRun(client: PoolClient, id: string, ruleSet: ActiveRuleSet): Promise<void> {
  const request = dryRunRequest(id);
  const checks = evaluatePureChecks(request, ruleSet.rules);
  await client.query('BEGIN');
  // Readiness waits for this: a lock held by a migration must not keep the replica down.
  await client.query("SET LOCAL statement_timeout = '3s'");
  await client.query(TOUCH_TABLES_SQL);
  await new ReserveRepository(client).reserve({
    reserveId: request.reserveId,
    playerId: request.playerId,
    currency: request.currency,
    stakeMinor: '100',
    potentialPayoutMinor: '200',
    isLive: false,
    eventIds: ['warm-up'],
    selections: request.selections,
    payloadHash: reserveFingerprint(request),
    ruleSetVersion: ruleSet.version,
    precheckReasons: checks.reasonCodes,
    precheckLimitChecks: checks.limitChecks,
    timings: { parseMs: 0, riskMs: 0 },
  });
  await client.query('ROLLBACK');
}

function warmPurePath(ruleSet: ActiveRuleSet): void {
  for (let round = 0; round < PURE_ROUNDS; round += 1) {
    const request = dryRunRequest('warm-up');
    evaluatePureChecks(request, ruleSet.rules);
    reserveFingerprint(request);
  }
}

/**
 * Warm-up of a replica before it listens (T173): opens every connection of the pool (the LISTEN one
 * is already open) and runs a rolled-back reserve on each. Best effort: it never throws, so a
 * failure costs a slow start and not a replica that stays down.
 */
export async function warmUp(app: INestApplication): Promise<WarmUpReport> {
  const startedAt = performance.now();
  const { pool } = app.get(DatabaseService);
  const ruleSets = app.get(RuleSetCache);
  const { databasePoolMax } = app.get<AppConfig>(APP_CONFIG);
  const size = databasePoolMax - (ruleSets.isListening ? 1 : 0);
  let dryRuns = 0;
  const errors: unknown[] = [];
  try {
    const ruleSet = await ruleSets.current();
    warmPurePath(ruleSet);
    const instance = randomBytes(6).toString('hex');
    // All held at once, so each attempt is a different connection.
    const attempts = await Promise.allSettled(Array.from({ length: size }, () => pool.connect()));
    await Promise.all(
      attempts.map(async (attempt, index) => {
        if (attempt.status === 'rejected') {
          errors.push(attempt.reason);
          return;
        }
        const client = attempt.value;
        try {
          await dryRun(client, `warm-up-${instance}-${String(index)}`, ruleSet);
          dryRuns += 1;
          client.release();
        } catch (error) {
          errors.push(error);
          // Destroyed, so its open transaction is discarded by the server.
          client.release(true);
        }
      }),
    );
  } catch (error) {
    errors.push(error);
  }
  const report = {
    dryRuns,
    failures: errors.length,
    durationMs: Math.round(performance.now() - startedAt),
  };
  if (errors.length === 0) logger.log({ message: 'replica warmed up', ...report });
  else logger.warn({ message: 'warm-up incomplete', ...report, error: String(errors[0]) });
  return report;
}
