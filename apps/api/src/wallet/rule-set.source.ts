import type { RuleSet } from 'contracts';

/** The rule set a decision is taken with: its version (stored in the decision) and its rules. */
export interface ActiveRuleSet {
  readonly version: number;
  readonly rules: RuleSet;
}

/** Port that yields the active rule set (cached; T09 adds LISTEN/NOTIFY refresh). */
export interface RuleSetSource {
  current(): Promise<ActiveRuleSet>;
}

/** Injection token for {@link RuleSetSource}. */
export const RULE_SET_SOURCE = Symbol('RULE_SET_SOURCE');
