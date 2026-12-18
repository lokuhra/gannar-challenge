import type {
  ReserveResponse,
  RiskLevel,
  RuleSet,
  Selection,
  SettleResult,
  SignalCode,
  SignalValue,
} from 'contracts';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import type { Clock } from '../../src/risk/clock';
import { OverrideService } from '../../src/risk/override.service';
import { RiskRepository } from '../../src/risk/risk.repository';
import { RiskService } from '../../src/risk/risk.service';
import { OperationsRepository } from '../../src/wallet/operations.repository';
import { OperationsService } from '../../src/wallet/operations.service';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { answered, settleRequest } from '../wallet/operations-helpers';
import {
  fixedRuleSet,
  publishRuleSet,
  reserve,
  reserveRequest,
  selection,
} from '../wallet/reserve-helpers';

/** A clock the test moves by hand: windows and cool-downs without real sleeps. */
export class ManualClock implements Clock {
  private currentMs: number;

  constructor(start = Date.parse('2026-12-18T12:00:00.000Z')) {
    this.currentMs = start;
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  advance(milliseconds: number): void {
    this.currentMs += milliseconds;
  }
}

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;

/** Rule set v1 without the velocity cap, so a profile's many bets are judged by the signals only. */
export const PROFILE_RULES_VERSION = 2;

/** Publishes {@link PROFILE_RULES_VERSION}: v1 with `velocityPer10s` far above any test burst. */
export async function publishProfileRules(pool: Pool): Promise<void> {
  await publishRuleSet(pool, PROFILE_RULES_VERSION, (rules: RuleSet) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '100000' } },
  }));
}

/** Reserve, settle and override services sharing one manual clock and one risk engine. */
export interface RiskHarness {
  readonly clock: ManualClock;
  readonly risk: RiskService;
  readonly reserves: ReserveService;
  readonly operations: OperationsService;
  readonly overrides: OverrideService;
}

export function riskHarness(pool: Pool, version = PROFILE_RULES_VERSION): RiskHarness {
  const clock = new ManualClock();
  const ruleSets = fixedRuleSet(pool, version);
  const repository = new RiskRepository(pool);
  const risk = new RiskService(repository, ruleSets, clock);
  return {
    clock,
    risk,
    reserves: new ReserveService(new ReserveRepository(pool), ruleSets, risk),
    operations: new OperationsService(new OperationsRepository(pool), risk),
    overrides: new OverrideService(repository, clock),
  };
}

let playerSequence = 0;

/** A fresh player with 1,000,000.00, so funds and exposure never interfere with the profile. */
export async function richPlayer(pool: Pool, prefix: string): Promise<string> {
  playerSequence += 1;
  const playerId = `${prefix}-${String(playerSequence)}`;
  await createPlayer(pool, playerId, 100_000_000n);
  return playerId;
}

/** One bet of a profile: stake, legs (odds), live flag, settle result and the time since the last bet. */
export interface ProfileBet {
  readonly stake: string;
  readonly odds: readonly string[];
  readonly isLive?: boolean;
  readonly result?: SettleResult;
  readonly gapMs?: number;
}

let eventSequence = 0;

function legsOf(bet: ProfileBet): Selection[] {
  return bet.odds.map((odds) => {
    eventSequence += 1;
    return selection(`PRF-E${String(eventSequence)}`, odds, { isLive: bet.isLive ?? false });
  });
}

/**
 * Plays one bet as the simulator would: moves the clock, reserves and, when accepted and a result
 * is given, settles it (WON pays the potential payout). Returns the reserve response.
 */
export async function playBet(
  harness: RiskHarness,
  playerId: string,
  bet: ProfileBet,
): Promise<ReserveResponse> {
  harness.clock.advance(bet.gapMs ?? MINUTE);
  const request = reserveRequest({ playerId, stake: bet.stake, selections: legsOf(bet) });
  const response = await reserve(harness.reserves, request);
  if (response.decision === 'ACCEPTED' && bet.result !== undefined) {
    const payout = bet.result === 'WON' ? request.potentialPayout : '0.00';
    answered(await harness.operations.settle(settleRequest(request, bet.result, payout)));
  }
  return response;
}

/** Plays every bet in order and returns the responses. */
export async function playBets(
  harness: RiskHarness,
  playerId: string,
  bets: readonly ProfileBet[],
): Promise<ReserveResponse[]> {
  const responses: ReserveResponse[] = [];
  for (const bet of bets) responses.push(await playBet(harness, playerId, bet));
  return responses;
}

/** Stored risk state of a player (`player_risk`), as the reserve function reads it. */
export interface StoredRisk {
  readonly score: number;
  readonly level: RiskLevel;
  readonly overrideLevel: RiskLevel | null;
  readonly effectiveLevel: RiskLevel;
  readonly belowThresholdSince: Date | null;
  readonly signals: SignalValue[];
}

export async function storedRisk(pool: Pool, playerId: string): Promise<StoredRisk> {
  const { rows } = await pool.query<StoredRisk>(
    `SELECT score, level, override_level AS "overrideLevel",
            coalesce(override_level, level) AS "effectiveLevel",
            below_threshold_since AS "belowThresholdSince", signals
     FROM player_risk WHERE player_id = $1`,
    [playerId],
  );
  return (
    rows[0] ?? {
      score: 0,
      level: 'LOW',
      overrideLevel: null,
      effectiveLevel: 'LOW',
      belowThresholdSince: null,
      signals: [],
    }
  );
}

/** Points of one signal in the stored state (0 when absent). */
export function pointsOf(risk: StoredRisk, code: SignalCode): number {
  return risk.signals.find((signal) => signal.code === code)?.points ?? 0;
}

/** One `player_level_history` row. */
export interface LevelHistoryRow {
  readonly fromLevel: RiskLevel | null;
  readonly toLevel: RiskLevel;
  readonly score: number;
  readonly cause: string;
  readonly actor: string | null;
  readonly reason: string | null;
}

export async function levelHistory(pool: Pool, playerId: string): Promise<LevelHistoryRow[]> {
  const { rows } = await pool.query<LevelHistoryRow>(
    `SELECT from_level AS "fromLevel", to_level AS "toLevel", score, cause, actor, reason
     FROM player_level_history WHERE player_id = $1 ORDER BY entry_id`,
    [playerId],
  );
  return rows;
}

/** Asserts every response was accepted (a profile whose bets all pass the hard limits). */
export function expectAllAccepted(responses: readonly ReserveResponse[]): void {
  const rejected = responses.filter((response) => response.decision !== 'ACCEPTED');
  expect(rejected.map((response) => response.reasonCodes)).toEqual([]);
}
