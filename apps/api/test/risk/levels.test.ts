import type { RiskLevel } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { nextLevel, type LevelState } from '../../src/risk/levels';
import { useTestDatabase } from '../db/test-database';
import {
  levelHistory,
  MINUTE,
  playBet,
  playBets,
  publishProfileRules,
  richPlayer,
  riskHarness,
  SECOND,
  storedRisk,
  type ProfileBet,
  type RiskHarness,
} from './risk-helpers';

// spec 002 CA-5: escalation is immediate; de-escalation only after the 15 minute cool-down below
// the threshold. Time comes from an injected clock (no real sleeps).
const db = useTestDatabase();
const COOLDOWN_SECONDS = 900;
const T0 = new Date('2026-12-18T12:00:00.000Z');
const at = (milliseconds: number): Date => new Date(T0.getTime() + milliseconds);

const state = (level: RiskLevel, belowThresholdSince: Date | null = null): LevelState => ({
  level,
  belowThresholdSince,
});

describe('spec 002 CA-5: level transitions (pure)', () => {
  it('escalates immediately, skipping levels when the score jumps', () => {
    expect(nextLevel(state('LOW'), 'MEDIUM', T0, COOLDOWN_SECONDS)).toEqual({
      state: state('MEDIUM'),
      change: { from: 'LOW', to: 'MEDIUM', cause: 'SCORE' },
    });
    expect(nextLevel(state('LOW'), 'BLOCKED', T0, COOLDOWN_SECONDS).state.level).toBe('BLOCKED');
  });

  it('a score below the level starts the cool-down and keeps the level', () => {
    expect(nextLevel(state('HIGH'), 'LOW', T0, COOLDOWN_SECONDS)).toEqual({
      state: state('HIGH', T0),
      change: null,
    });
  });

  it('keeps the level until 15 min have passed, then drops straight to the score level', () => {
    const cooling = state('HIGH', T0);
    expect(nextLevel(cooling, 'LOW', at(COOLDOWN_SECONDS * 1_000 - 1), COOLDOWN_SECONDS)).toEqual({
      state: cooling,
      change: null,
    });
    expect(nextLevel(cooling, 'LOW', at(COOLDOWN_SECONDS * 1_000), COOLDOWN_SECONDS)).toEqual({
      state: state('LOW'),
      change: { from: 'HIGH', to: 'LOW', cause: 'COOLDOWN' },
    });
  });

  it('a score back at the level cancels the cool-down; above it escalates at once', () => {
    const cooling = state('MEDIUM', T0);
    expect(nextLevel(cooling, 'MEDIUM', at(MINUTE), COOLDOWN_SECONDS)).toEqual({
      state: state('MEDIUM'),
      change: null,
    });
    expect(nextLevel(cooling, 'HIGH', at(MINUTE), COOLDOWN_SECONDS)).toEqual({
      state: state('HIGH'),
      change: { from: 'MEDIUM', to: 'HIGH', cause: 'SCORE' },
    });
  });

  it('uses the cool-down of the rule set', () => {
    const cooling = state('MEDIUM', T0);
    expect(nextLevel(cooling, 'LOW', at(60 * SECOND), 60).state.level).toBe('LOW');
  });
});

/** 20 pre-match bets 300 ms apart: BURST_CADENCE 30 points, MEDIUM. */
const BURST = Array.from({ length: 20 }, (): ProfileBet => ({
  stake: '1.00',
  odds: ['1.90'],
  gapMs: 300,
}));

describe('spec 002 CA-5: escalation and cool-down through reserve events', () => {
  let harness: RiskHarness;

  beforeAll(async () => {
    await publishProfileRules(db.pool);
    harness = riskHarness(db.pool);
  });

  it('escalates on the event that crosses the threshold: the very next bet is decided at MEDIUM', async () => {
    const playerId = await richPlayer(db.pool, 'esc');
    const responses = await playBets(harness, playerId, BURST);
    // The level is recomputed right after each event (spec 002: lag of one event).
    expect(responses.at(-1)?.riskLevel).toBe('LOW');
    expect(await storedRisk(db.pool, playerId)).toMatchObject({ score: 30, level: 'MEDIUM' });
    const next = await playBet(harness, playerId, { stake: '250.01', odds: ['1.90'], gapMs: 300 });
    expect(next).toMatchObject({ riskLevel: 'MEDIUM', reasonCodes: ['STAKE_ABOVE_MAX'] });
  });

  it('stays MEDIUM for 15 min below the threshold, then de-escalates; history records both', async () => {
    const playerId = await richPlayer(db.pool, 'cool');
    await playBets(harness, playerId, BURST);
    // One quiet bet a minute later: score 0, the cool-down starts at this event.
    await playBet(harness, playerId, { stake: '1.00', odds: ['1.90'], gapMs: MINUTE });
    const cooling = await storedRisk(db.pool, playerId);
    expect(cooling).toMatchObject({ score: 0, level: 'MEDIUM' });
    expect(cooling.belowThresholdSince).toEqual(harness.clock.now());

    // Same small stake as the burst: a bigger one would itself be a STAKE_SPIKE and reset the cool-down.
    const almost = await playBet(harness, playerId, {
      stake: '1.00',
      odds: ['1.90'],
      gapMs: 15 * MINUTE - 1,
    });
    expect(almost).toMatchObject({ riskLevel: 'MEDIUM', decision: 'ACCEPTED' });
    expect((await storedRisk(db.pool, playerId)).level).toBe('MEDIUM');

    await playBet(harness, playerId, { stake: '1.00', odds: ['1.90'], gapMs: 1 });
    expect(await storedRisk(db.pool, playerId)).toMatchObject({
      level: 'LOW',
      belowThresholdSince: null,
    });
    expect(await levelHistory(db.pool, playerId)).toEqual([
      expect.objectContaining({ fromLevel: 'LOW', toLevel: 'MEDIUM', score: 30, cause: 'SCORE' }),
      expect.objectContaining({ fromLevel: 'MEDIUM', toLevel: 'LOW', cause: 'COOLDOWN' }),
    ]);
    // The next bet is decided with the LOW limits again (max stake 500.00, not 250.00).
    const after = await playBet(harness, playerId, { stake: '250.01', odds: ['1.90'] });
    expect(after).toMatchObject({ riskLevel: 'LOW', decision: 'ACCEPTED' });
  });

  it('a new burst during the cool-down cancels it: the 15 min count again from scratch', async () => {
    const playerId = await richPlayer(db.pool, 'flap');
    await playBets(harness, playerId, BURST);
    await playBet(harness, playerId, { stake: '1.00', odds: ['1.90'], gapMs: MINUTE });
    harness.clock.advance(10 * MINUTE);
    await playBets(harness, playerId, BURST);
    expect(await storedRisk(db.pool, playerId)).toMatchObject({
      level: 'MEDIUM',
      belowThresholdSince: null,
    });
    // 15 min after the first quiet bet, but only 6 after the second burst: still MEDIUM.
    await playBet(harness, playerId, { stake: '1.00', odds: ['1.90'], gapMs: 6 * MINUTE });
    expect((await storedRisk(db.pool, playerId)).level).toBe('MEDIUM');
    expect((await levelHistory(db.pool, playerId)).map((row) => row.cause)).toEqual(['SCORE']);
  });
});
