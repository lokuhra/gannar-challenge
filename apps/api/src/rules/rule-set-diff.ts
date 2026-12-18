import { isDeepStrictEqual } from 'node:util';
import type { RuleSet } from 'contracts';

/** One changed value of a rule set (contract RuleChange.diff entry). */
export interface RuleDiffEntry {
  readonly path: string;
  readonly before: unknown;
  readonly after: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collect(path: string, before: unknown, after: unknown, out: RuleDiffEntry[]): void {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) collect(path ? `${path}.${key}` : key, before[key], after[key], out);
    return;
  }
  // Leaves and arrays (signal tiers) are compared as whole values.
  if (!isDeepStrictEqual(before, after)) {
    out.push({ path, before: before ?? null, after: after ?? null });
  }
}

/**
 * Changed leaves between two rule sets, sorted by path, for the append-only audit trail
 * (spec 002: `rule_audit` keeps who, when, old, new, reason and the diff). A value present on one
 * side only is recorded with `null` on the other (JSON has no undefined).
 */
export function diffRuleSets(before: RuleSet, after: RuleSet): RuleDiffEntry[] {
  const entries: RuleDiffEntry[] = [];
  collect('', before, after, entries);
  return entries.sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
}
