import {
  MONEY_PATTERN,
  ODDS_PATTERN,
  parseMoney,
  parseOdds,
  RuleSetSchema,
  type LimitValue,
  type RuleSet,
  type SignalCode,
  type SignalRule,
} from 'contracts';
import type { z } from 'zod';

/** One field problem, shaped like the contract Error.details entry. */
export interface RuleIssue {
  readonly path: string;
  readonly issue: string;
}

export type RuleSetValidation =
  | { readonly isValid: true; readonly rules: RuleSet }
  | { readonly isValid: false; readonly issues: readonly RuleIssue[] };

/** Issue paths are relative to the publish request body, whose rule set lives under `rules`. */
const ROOT = 'rules';
/** Contract ReserveRequest.selections allows at most 50 (and `bets.event_ids` too). */
const MAX_SELECTIONS = 50n;
/** A velocity cap above this is no cap at all; keeps the SQL cast far from overflow. */
const MAX_VELOCITY = 100_000n;
const COUNT_PATTERN = /^[1-9][0-9]{0,5}$/;
/** Multipliers are ratios applied in SQL numeric; 4 decimals rule out float artefacts (0.1 + 0.2). */
const MULTIPLIER_PATTERN = /^(0|1)(\.[0-9]{1,4})?$/;
/** Longest hold before an un-debited reserve expires (spec 003 default 120 s). */
const MAX_HOLD_TTL_SECONDS = 3_600;
/** Longest de-escalation cool-down (spec 002 default 15 min). */
const MAX_COOLDOWN_SECONDS = 86_400;
/** Signals whose thresholds are shares of a sample (0 < threshold <= 1). */
const SHARE_SIGNALS: ReadonlySet<SignalCode> = new Set([
  'LIVE_HEAVY',
  'LONGSHOT_ACCA',
  'HIGH_REJECT_RATIO',
]);
/** Signals measured over a time window; the others over a minimum sample of bets. */
const WINDOW_SIGNALS: ReadonlySet<SignalCode> = new Set(['BURST_CADENCE', 'LIMIT_PROBING']);

type LimitName = keyof RuleSet['limits'];
type LimitKind = 'money' | 'count' | 'odds';
/** `max` limits cap a value (a live override may only be lower); `min` limits floor it (only higher). */
type LimitSense = 'max' | 'min';

/** Every limit of the contract with its unit and direction (registry, conventions/02). */
const LIMITS: Readonly<Record<LimitName, { kind: LimitKind; sense: LimitSense }>> = {
  minStake: { kind: 'money', sense: 'min' },
  maxStake: { kind: 'money', sense: 'max' },
  maxPayout: { kind: 'money', sense: 'max' },
  playerExposure: { kind: 'money', sense: 'max' },
  eventLiability: { kind: 'money', sense: 'max' },
  velocityPer10s: { kind: 'count', sense: 'max' },
  maxSelections: { kind: 'count', sense: 'max' },
  minOdds: { kind: 'odds', sense: 'min' },
  maxOdds: { kind: 'odds', sense: 'max' },
  dailyNetLoss: { kind: 'money', sense: 'max' },
};

const LIMIT_NAMES = Object.keys(LIMITS) as LimitName[];

class IssueList {
  readonly items: RuleIssue[] = [];

  add(path: string, issue: string): void {
    this.items.push({ path: `${ROOT}.${path}`, issue });
  }
}

function fromZod(issues: z.ZodError['issues']): RuleIssue[] {
  return issues.flatMap((issue) => {
    const path = [ROOT, ...issue.path.map(String)].join('.');
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ path: `${path}.${key}`, issue: 'Unknown field' }));
    }
    return [{ path, issue: issue.message }];
  });
}

/** A limit value in comparable integer units (cents, counts, odds hundredths), or undefined. */
function amountOf(kind: LimitKind, value: string): bigint | undefined {
  switch (kind) {
    case 'money':
      return MONEY_PATTERN.test(value) ? parseMoney(value) : undefined;
    case 'count':
      return COUNT_PATTERN.test(value) ? BigInt(value) : undefined;
    case 'odds':
      return ODDS_PATTERN.test(value) ? parseOdds(value) : undefined;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

const FORMAT_HINT: Readonly<Record<LimitKind, string>> = {
  money: 'Must be a Money string such as "500.00"',
  count: 'Must be a positive whole number such as "20"',
  odds: 'Must be an Odds string such as "1.01"',
};

interface ParsedLimit {
  readonly base: bigint;
  readonly live: bigint | undefined;
}

/** Checks one limit's format, its live override direction and its range. */
function checkLimit(
  name: LimitName,
  limit: LimitValue,
  issues: IssueList,
): ParsedLimit | undefined {
  const { kind, sense } = LIMITS[name];
  const base = amountOf(kind, limit.base);
  const live = limit.live === undefined ? undefined : amountOf(kind, limit.live);
  if (base === undefined) issues.add(`limits.${name}.base`, FORMAT_HINT[kind]);
  if (limit.live !== undefined && live === undefined)
    issues.add(`limits.${name}.live`, FORMAT_HINT[kind]);
  if (base === undefined) return undefined;
  if (live !== undefined && (sense === 'max' ? live > base : live < base)) {
    const direction = sense === 'max' ? 'above' : 'below';
    issues.add(
      `limits.${name}.live`,
      `Live value must not be ${direction} the base value (live never relaxes a limit)`,
    );
  }
  return { base, live };
}

function checkLimitRanges(
  parsed: Partial<Record<LimitName, ParsedLimit>>,
  issues: IssueList,
): void {
  const { minStake, maxStake, minOdds, maxOdds, maxSelections, velocityPer10s } = parsed;
  if (minStake && minStake.base <= 0n) issues.add('limits.minStake.base', 'Must be above 0.00');
  if (minStake && maxStake && minStake.base > maxStake.base) {
    issues.add('limits.minStake.base', 'Must not be above limits.maxStake.base');
  } else if (
    minStake &&
    maxStake &&
    (minStake.live ?? minStake.base) > (maxStake.live ?? maxStake.base)
  ) {
    issues.add('limits.minStake.live', 'Live minimum must not be above the live maximum stake');
  }
  if (minOdds && maxOdds && minOdds.base >= maxOdds.base) {
    issues.add('limits.minOdds.base', 'Must be below limits.maxOdds.base');
  }
  if (maxSelections && maxSelections.base > MAX_SELECTIONS) {
    issues.add(
      'limits.maxSelections.base',
      `Must not exceed ${MAX_SELECTIONS.toString()} (contract)`,
    );
  }
  if (velocityPer10s && velocityPer10s.base > MAX_VELOCITY) {
    issues.add('limits.velocityPer10s.base', `Must not exceed ${MAX_VELOCITY.toString()}`);
  }
}

function checkLimits(rules: RuleSet, issues: IssueList): void {
  const parsed: Partial<Record<LimitName, ParsedLimit>> = {};
  for (const name of LIMIT_NAMES) {
    const limit = checkLimit(name, rules.limits[name], issues);
    if (limit) parsed[name] = limit;
  }
  checkLimitRanges(parsed, issues);
}

/** spec 002: `LOW >= MEDIUM >= HIGH`; LOW above zero (blocking everyone is the BLOCKED level's job). */
function checkMultipliers({ levelMultipliers: m }: RuleSet, issues: IssueList): void {
  for (const level of ['LOW', 'MEDIUM', 'HIGH'] as const) {
    if (!MULTIPLIER_PATTERN.test(String(m[level]))) {
      issues.add(`levelMultipliers.${level}`, 'Must have at most 4 decimals');
    }
  }
  if (m.LOW <= 0) issues.add('levelMultipliers.LOW', 'Must be above 0');
  if (m.MEDIUM > m.LOW) issues.add('levelMultipliers.MEDIUM', 'Must not be above LOW');
  if (m.HIGH > m.MEDIUM) issues.add('levelMultipliers.HIGH', 'Must not be above MEDIUM');
}

/** spec 002 level table: score bands are ordered, so MEDIUM < HIGH < BLOCKED. */
function checkThresholds({ levelThresholds: t }: RuleSet, issues: IssueList): void {
  if (t.HIGH <= t.MEDIUM) issues.add('levelThresholds.HIGH', 'Must be above MEDIUM');
  if (t.BLOCKED <= t.HIGH) issues.add('levelThresholds.BLOCKED', 'Must be above HIGH');
}

function checkSignal(code: SignalCode, signal: SignalRule, issues: IssueList): void {
  const path = `signals.${code}`;
  if (WINDOW_SIGNALS.has(code) && signal.windowSeconds === undefined) {
    issues.add(`${path}.windowSeconds`, 'Required for this signal');
  }
  if (!WINDOW_SIGNALS.has(code) && signal.minSample === undefined) {
    issues.add(`${path}.minSample`, 'Required for this signal');
  }
  signal.tiers.forEach((tier, index) => {
    const tierPath = `${path}.tiers.${index.toString()}`;
    const previous = index > 0 ? signal.tiers[index - 1] : undefined;
    if (tier.threshold <= 0) issues.add(`${tierPath}.threshold`, 'Must be above 0');
    else if (SHARE_SIGNALS.has(code) && tier.threshold > 1) {
      issues.add(`${tierPath}.threshold`, 'Is a share: must not be above 1');
    } else if (previous && tier.threshold <= previous.threshold) {
      issues.add(`${tierPath}.threshold`, 'Must be above the previous tier threshold');
    }
    if (previous && tier.points < previous.points) {
      issues.add(`${tierPath}.points`, 'Must not be below the previous tier points');
    }
  });
}

function checkSignals(rules: RuleSet, issues: IssueList): void {
  for (const [code, signal] of Object.entries(rules.signals) as [SignalCode, SignalRule][]) {
    checkSignal(code, signal, issues);
  }
}

function checkTimings(rules: RuleSet, issues: IssueList): void {
  if (rules.holdTtlSeconds > MAX_HOLD_TTL_SECONDS) {
    issues.add('holdTtlSeconds', `Must not exceed ${MAX_HOLD_TTL_SECONDS.toString()}`);
  }
  if (rules.deEscalationCooldownSeconds > MAX_COOLDOWN_SECONDS) {
    issues.add('deEscalationCooldownSeconds', `Must not exceed ${MAX_COOLDOWN_SECONDS.toString()}`);
  }
}

/**
 * Event-liability counters are sharded by `eventLiabilityShards` (K) and each shard is capped at
 * `floor(cap / K)`. Counters already used under one K stay in their shards, so changing K at
 * runtime could let the sum of shards pass the cap (spec 002 CA-3). Changing K needs a migration.
 */
function checkTransition(rules: RuleSet, base: RuleSet | undefined, issues: IssueList): void {
  if (!base) return;
  if (rules.eventLiabilityShards !== base.eventLiabilityShards) {
    issues.add(
      'eventLiabilityShards',
      `Cannot change at runtime (active value ${base.eventLiabilityShards.toString()}); needs a data migration`,
    );
    return;
  }
  if (base.eventLiabilityShards > 1) checkShardedLiabilityDecrease(rules, base, issues);
}

/**
 * With K > 1 a lower event-liability cap cannot be published (T40a, D122): a shard filled under
 * the old cap keeps up to `floor(old / K)` while the other shards fill up to `floor(new / K)`, so
 * the sum of shards could pass the new cap (spec 002 CA-3). With K = 1 the single row is checked
 * against the new cap by the next bet, so lowering is safe. The live cap is compared as applied
 * (`live ?? base`). Lowering with K > 1 needs a data step that rebalances the shards first.
 */
function checkShardedLiabilityDecrease(rules: RuleSet, base: RuleSet, issues: IssueList): void {
  const next = rules.limits.eventLiability;
  const previous = base.limits.eventLiability;
  if (!MONEY_PATTERN.test(next.base) || !MONEY_PATTERN.test(previous.base)) return;
  const reason = `Cannot be lowered at runtime with ${base.eventLiabilityShards.toString()} shards (sum of shards could pass the new cap)`;
  if (parseMoney(next.base) < parseMoney(previous.base)) {
    issues.add('limits.eventLiability.base', reason);
    return;
  }
  const nextLive = next.live ?? next.base;
  const previousLive = previous.live ?? previous.base;
  if (!MONEY_PATTERN.test(nextLive) || !MONEY_PATTERN.test(previousLive)) return;
  if (parseMoney(nextLive) < parseMoney(previousLive)) {
    issues.add('limits.eventLiability.live', reason);
  }
}

/**
 * Validates a rule set for publication (spec 002 "Runtime editing"): the contract shape first, then
 * the ranges and orderings the contract cannot express. Every problem is reported with its path.
 * `base` is the version the operator edited, for the rules that constrain a transition.
 */
export function validateRuleSet(input: unknown, base?: RuleSet): RuleSetValidation {
  const parsed = RuleSetSchema.safeParse(input);
  if (!parsed.success) return { isValid: false, issues: fromZod(parsed.error.issues) };
  const rules = parsed.data;
  const issues = new IssueList();
  checkLimits(rules, issues);
  checkMultipliers(rules, issues);
  checkThresholds(rules, issues);
  checkSignals(rules, issues);
  checkTimings(rules, issues);
  checkTransition(rules, base, issues);
  return issues.items.length === 0
    ? { isValid: true, rules }
    : { isValid: false, issues: issues.items };
}
