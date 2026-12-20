import type {
  DecisionDetail,
  DecisionSummary,
  OperationsView,
  Operator,
  Overview,
  PlayerRiskDetail,
  PlayerRiskSummary,
  RuleChange,
  RuleSetVersion,
} from 'contracts';

export const OPERATOR: Operator = { username: 'operator', role: 'operator' };
export const VIEWER: Operator = { username: 'viewer', role: 'viewer' };

export const BALANCE = {
  playerId: 'P-risky',
  currency: 'USD',
  total: '480.00',
  held: '20.00',
  available: '460.00',
};

export function playerSummary(overrides: Partial<PlayerRiskSummary> = {}): PlayerRiskSummary {
  return {
    playerId: 'P-risky',
    displayName: 'Rita Risky',
    isRisky: true,
    level: 'HIGH',
    isLevelOverridden: false,
    score: 82,
    topSignals: ['STAKE_SPIKE', 'BURST_CADENCE'],
    requestsAnalysed: 137,
    acceptedCount: 90,
    rejectedCount: 47,
    balance: BALANCE,
    openExposure: '75.50',
    lastActivityAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

export function playerDetail(overrides: Partial<PlayerRiskDetail> = {}): PlayerRiskDetail {
  return {
    ...playerSummary(),
    signals: [
      { code: 'STAKE_SPIKE', value: 7.5, threshold: 5, points: 40 },
      { code: 'BURST_CADENCE', value: 12, threshold: 8, points: 42 },
    ],
    effectiveLimits: { STAKE_ABOVE_MAX: '50.00', PLAYER_EXPOSURE_LIMIT: '150.00' },
    override: null,
    levelHistory: [
      { level: 'LOW', score: 10, changedAt: '2026-12-17T09:00:00.000Z' },
      { level: 'HIGH', score: 82, changedAt: '2026-12-17T09:30:00.000Z' },
    ],
    recentDecisions: [decisionSummary()],
    topups: [],
    ...overrides,
  };
}

export function decisionSummary(overrides: Partial<DecisionSummary> = {}): DecisionSummary {
  return {
    decisionId: '0b0f1e0a-1c3b-4d5e-8f70-123456789abc',
    reserveId: 'B-1',
    playerId: 'P-risky',
    decision: 'REJECTED',
    reasonCodes: ['STAKE_ABOVE_MAX'],
    riskLevel: 'HIGH',
    currency: 'USD',
    stake: '80.00',
    potentialPayout: '240.00',
    betState: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

export function decisionDetail(overrides: Partial<DecisionDetail> = {}): DecisionDetail {
  return {
    ...decisionSummary(),
    score: 82,
    signals: [{ code: 'STAKE_SPIKE', value: 7.5, threshold: 5, points: 40 }],
    limitChecks: [
      { code: 'STAKE_ABOVE_MAX', value: '80.00', limit: '50.00', isPassed: false },
      { code: 'STAKE_BELOW_MIN', value: '80.00', limit: '1.00', isPassed: true },
    ],
    ruleSetVersion: 4,
    requestCountForPlayer: 137,
    timings: { parseMs: 0.2, riskMs: 0.9, dbMs: 3.4, totalMs: 4.8 },
    selections: [{ eventId: 'E-1', market: 'match_winner', odds: '3.00', isLive: true }],
    balanceBefore: BALANCE,
    balanceAfter: BALANCE,
    ...overrides,
  };
}

const limit = (base: string, live?: string): { base: string; live?: string } =>
  live === undefined ? { base } : { base, live };
const tier = [{ threshold: 5, points: 40 }];

export function ruleSetVersion(overrides: Partial<RuleSetVersion> = {}): RuleSetVersion {
  return {
    version: 4,
    publishedBy: 'operator',
    publishedAt: '2026-12-17T08:00:00.000Z',
    reason: 'Initial tuning',
    rules: {
      limits: {
        minStake: limit('1.00'),
        maxStake: limit('100.00', '50.00'),
        maxPayout: limit('5000.00'),
        playerExposure: limit('300.00'),
        eventLiability: limit('50000.00'),
        velocityPer10s: limit('5'),
        maxSelections: limit('3'),
        minOdds: limit('1.01'),
        maxOdds: limit('1000.00'),
        dailyNetLoss: limit('1000.00'),
      },
      levelMultipliers: { LOW: 1, MEDIUM: 0.5, HIGH: 0.25 },
      levelThresholds: { MEDIUM: 30, HIGH: 60, BLOCKED: 90 },
      signals: {
        STAKE_SPIKE: { isEnabled: true, minSample: 5, tiers: tier },
        SHARP_PROFIT: { isEnabled: true, minSample: 10, tiers: tier },
        LIVE_HEAVY: { isEnabled: true, tiers: tier },
        BURST_CADENCE: { isEnabled: true, windowSeconds: 10, tiers: tier },
        LIMIT_PROBING: { isEnabled: true, tiers: tier },
        LONGSHOT_ACCA: { isEnabled: false, tiers: tier },
        HIGH_REJECT_RATIO: { isEnabled: true, tiers: tier },
      },
      deEscalationCooldownSeconds: 600,
      eventLiabilityShards: 16,
      holdTtlSeconds: 120,
    },
    ...overrides,
  };
}

export function ruleChange(overrides: Partial<RuleChange> = {}): RuleChange {
  return {
    changeId: '5f3c2c1e-9d2a-4b53-9a52-0a4d6c2d9e11',
    kind: 'RULESET_PUBLISHED',
    actor: 'operator',
    reason: 'Tighten stake cap',
    changedAt: '2026-12-17T08:30:00.000Z',
    fromVersion: 3,
    toVersion: 4,
    diff: [{ path: 'limits.maxStake.base', before: '200.00', after: '100.00' }],
    ...overrides,
  };
}

export function overview(overrides: Partial<Overview> = {}): Overview {
  return {
    requestsPerSecond: 812.4,
    acceptedLastMinute: 40_100,
    rejectedLastMinute: 8_200,
    rejectionsByReason: { STAKE_ABOVE_MAX: 5_000, VELOCITY_LIMIT: 3_200 },
    p99Ms: 41.2,
    playersByLevel: { LOW: 900, MEDIUM: 80, HIGH: 15, BLOCKED: 5 },
    reconciliationStatus: 'OK',
    deadLetterCount: 2,
    activeRuleSetVersion: 4,
    instances: 2,
    ...overrides,
  };
}

export function operationsView(overrides: Partial<OperationsView> = {}): OperationsView {
  return {
    windowSeconds: 300,
    generatedAt: '2026-12-18T20:10:00.000Z',
    requestsPerSecond: Array.from({ length: 30 }, (_, index) => ({
      at: new Date(Date.parse('2026-12-18T20:05:10.000Z') + index * 10_000).toISOString(),
      perSecond: index === 29 ? 120 : 10,
    })),
    stages: [
      { stage: 'parse', count: 900, p50Ms: 0.1, p95Ms: 0.2, p99Ms: 0.4 },
      { stage: 'risk', count: 900, p50Ms: 0.5, p95Ms: 1.5, p99Ms: 2.5 },
      { stage: 'db', count: 900, p50Ms: 4.8, p95Ms: 6.5, p99Ms: 8.8 },
      { stage: 'total', count: 900, p50Ms: 6, p95Ms: 9, p99Ms: 13.25 },
    ],
    accepted: 800,
    rejected: 100,
    rejectionsByReason: { STAKE_BELOW_MIN: 60, VELOCITY_LIMIT: 40 },
    worst: [
      {
        decisionId: '3f1c2b0e-5a2d-4c8e-9a41-1d2e3f4a5b6c',
        reserveId: 'R-slow-1',
        playerId: 'player1',
        decision: 'REJECTED',
        reasonCodes: ['VELOCITY_LIMIT'],
        riskLevel: 'HIGH',
        score: 71,
        totalMs: 88.5,
        createdAt: '2026-12-18T20:09:30.000Z',
        topSignals: ['BURST_CADENCE', 'STAKE_SPIKE'],
      },
    ],
    ...overrides,
  };
}
