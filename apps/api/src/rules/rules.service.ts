import {
  DateTimeSchema,
  RuleChangeSchema,
  RuleSetSchema,
  UuidSchema,
  type OperatorRole,
  type RuleChange,
  type RuleSet,
  type RuleSetVersion,
} from 'contracts';
import { z } from 'zod';
import type { RuleSetCache } from './rule-set.cache';
import { diffRuleSets } from './rule-set-diff';
import { validateRuleSet, type RuleIssue } from './rule-set-validation';
import type {
  ChangeCursor,
  RulesRepository,
  StoredRuleChange,
  StoredRuleSet,
} from './rules.repository';

/** Who asks for a rule change: the operator of the back-office session (T12). */
export interface RuleActor {
  readonly username: string;
  readonly role: OperatorRole;
}

export interface PublishCommand {
  readonly actor: RuleActor;
  /** The version the operator edited; the publication fails STALE if it is no longer active. */
  readonly baseVersion: number;
  readonly rules: unknown;
  readonly reason: string;
}

/**
 * Result of a publication. The back-office controller (T12) maps it to the contract:
 * PUBLISHED 201, INVALID 400 RULESET_INVALID with `issues` as details, FORBIDDEN 403,
 * STALE 409 RULESET_STALE.
 */
export type PublishOutcome =
  | { readonly kind: 'PUBLISHED'; readonly ruleSet: RuleSetVersion }
  | { readonly kind: 'STALE'; readonly activeVersion: number }
  | { readonly kind: 'INVALID'; readonly issues: readonly RuleIssue[] }
  | { readonly kind: 'FORBIDDEN' };

export interface HistoryQuery {
  readonly limit: number;
  readonly cursor?: string;
}

export interface HistoryPage {
  readonly items: RuleChange[];
  readonly nextCursor: string | null;
}

/** A history cursor that does not decode (T12 answers 400). */
export class InvalidCursorError extends Error {
  constructor() {
    super('invalid history cursor');
  }
}

/** Roles allowed to publish: deny by default (conventions/05), only `operator` may change rules. */
const PUBLISHER_ROLES: ReadonlySet<OperatorRole> = new Set(['operator']);
/** Contract publishRuleSet: reason 5..500 characters; blank padding does not count. */
const REASON_MIN_LENGTH = 5;
const REASON_MAX_LENGTH = 500;
/** Contract Limit parameter: 1..200. */
const MAX_PAGE_SIZE = 200;

const CursorSchema = z.strictObject({ changedAt: DateTimeSchema, changeId: UuidSchema });

function encodeCursor(change: StoredRuleChange): string {
  const cursor: ChangeCursor = { changedAt: change.changedAt, changeId: change.changeId };
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor(cursor: string): ChangeCursor {
  try {
    return CursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new InvalidCursorError();
  }
}

function toVersion(stored: StoredRuleSet): RuleSetVersion {
  return {
    version: stored.version,
    rules: RuleSetSchema.parse(stored.rules),
    publishedBy: stored.publishedBy,
    publishedAt: stored.publishedAt.toISOString(),
    reason: stored.reason,
  };
}

function toChange(stored: StoredRuleChange): RuleChange {
  return RuleChangeSchema.parse({
    changeId: stored.changeId,
    kind: stored.kind,
    actor: stored.actor,
    reason: stored.reason,
    changedAt: stored.changedAt,
    fromVersion: stored.fromVersion,
    toVersion: stored.toVersion,
    playerId: stored.playerId,
    diff: stored.diff,
  });
}

function reasonIssues(reason: string): RuleIssue[] {
  const length = reason.trim().length;
  if (length >= REASON_MIN_LENGTH && length <= REASON_MAX_LENGTH) return [];
  return [
    {
      path: 'reason',
      issue: `Must have ${REASON_MIN_LENGTH.toString()} to ${REASON_MAX_LENGTH.toString()} characters`,
    },
  ];
}

/**
 * Runtime rule sets (spec 002 "Runtime editing", CA-6): validated, immutable, versioned
 * publications with optimistic concurrency on `baseVersion` and an audit row with the diff.
 */
export class RulesService {
  constructor(
    private readonly repository: RulesRepository,
    private readonly cache: RuleSetCache,
  ) {}

  async publish(command: PublishCommand): Promise<PublishOutcome> {
    if (!PUBLISHER_ROLES.has(command.actor.role)) return { kind: 'FORBIDDEN' };
    const active = await this.repository.findActive();
    if (!active) throw new Error('no rule set published');
    if (active.version !== command.baseVersion)
      return { kind: 'STALE', activeVersion: active.version };

    const base = RuleSetSchema.parse(active.rules);
    const validation = validateRuleSet(command.rules, base);
    const issues = [
      ...reasonIssues(command.reason),
      ...(validation.isValid ? [] : validation.issues),
    ];
    if (!validation.isValid || issues.length > 0) return { kind: 'INVALID', issues };

    return this.insert(command, base, validation.rules);
  }

  async active(): Promise<RuleSetVersion> {
    const active = await this.repository.findActive();
    if (!active) throw new Error('no rule set published');
    return toVersion(active);
  }

  async version(version: number): Promise<RuleSetVersion | undefined> {
    const stored = await this.repository.findVersion(version);
    return stored ? toVersion(stored) : undefined;
  }

  /** Audit trail of rule and override changes, newest first. */
  async history(query: HistoryQuery): Promise<HistoryPage> {
    const cursor = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    const limit = Math.min(Math.max(Math.trunc(query.limit), 1), MAX_PAGE_SIZE);
    const rows = await this.repository.listChanges(limit + 1, cursor);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(toChange),
      nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
    };
  }

  private async insert(
    command: PublishCommand,
    base: RuleSet,
    rules: RuleSet,
  ): Promise<PublishOutcome> {
    const diff = diffRuleSets(base, rules);
    if (diff.length === 0) {
      return {
        kind: 'INVALID',
        issues: [{ path: 'rules', issue: 'No change from the active version' }],
      };
    }
    const stored = await this.repository.insertNext({
      baseVersion: command.baseVersion,
      rules,
      diff,
      actor: command.actor.username,
      reason: command.reason.trim(),
    });
    if (!stored) {
      const latest = await this.repository.findActive();
      return { kind: 'STALE', activeVersion: latest?.version ?? command.baseVersion };
    }
    const published = toVersion(stored);
    // This replica applies it on its very next request; the others get the NOTIFY (or the poll).
    this.cache.accept({ version: published.version, rules: published.rules });
    return { kind: 'PUBLISHED', ruleSet: published };
  }
}
