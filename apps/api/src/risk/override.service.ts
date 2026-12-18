import type { OperatorRole, RiskLevel } from 'contracts';
import type { RuleIssue } from '../rules/rule-set-validation';
import type { RuleActor } from '../rules/rules.service';
import type { Clock } from './clock';
import type { RiskRepository } from './risk.repository';

/** An operator sets (or, with level null, clears) the level of one player. */
export interface OverrideCommand {
  readonly actor: RuleActor;
  readonly playerId: string;
  readonly level: RiskLevel | null;
  readonly reason: string;
}

/**
 * Result of an override. The back-office controller (T12) maps it to the contract:
 * APPLIED 200, INVALID 400 with `issues` as details, FORBIDDEN 403, NOT_FOUND 404.
 */
export type OverrideOutcome =
  | {
      readonly kind: 'APPLIED';
      /** Effective level from the next bet on: the override, or the score level once cleared. */
      readonly level: RiskLevel;
      readonly overrideLevel: RiskLevel | null;
      readonly score: number;
    }
  | { readonly kind: 'INVALID'; readonly issues: readonly RuleIssue[] }
  | { readonly kind: 'FORBIDDEN' }
  | { readonly kind: 'NOT_FOUND' };

/** Roles allowed to override a level: deny by default (conventions/05). */
const OVERRIDER_ROLES: ReadonlySet<OperatorRole> = new Set(['operator']);
/** Contract LevelOverrideRequest: reason 5..500 characters; blank padding does not count. */
const REASON_MIN_LENGTH = 5;
const REASON_MAX_LENGTH = 500;

function reasonIssues(reason: string): RuleIssue[] {
  const length = reason.length;
  if (length >= REASON_MIN_LENGTH && length <= REASON_MAX_LENGTH) return [];
  return [
    {
      path: 'reason',
      issue: `Must have ${REASON_MIN_LENGTH.toString()} to ${REASON_MAX_LENGTH.toString()} characters`,
    },
  ];
}

/**
 * Operator level override (spec 002 CA-8). The effective level is `coalesce(override, level)`,
 * which `wallet_reserve` reads under the wallet lock, so it applies from the next bet. Every
 * change writes a `rule_audit` row and a `player_level_history` row in the same transaction.
 */
export class OverrideService {
  constructor(
    private readonly repository: RiskRepository,
    private readonly clock: Clock,
  ) {}

  setOverride(command: OverrideCommand): Promise<OverrideOutcome> {
    if (!OVERRIDER_ROLES.has(command.actor.role)) return Promise.resolve({ kind: 'FORBIDDEN' });
    const reason = command.reason.trim();
    const issues = reasonIssues(reason);
    if (issues.length > 0) return Promise.resolve({ kind: 'INVALID', issues });

    return this.repository.inTransaction(async (transaction): Promise<OverrideOutcome> => {
      const row = await transaction.lockPlayer(command.playerId);
      if (!row) return { kind: 'NOT_FOUND' };
      const at = this.clock.now();
      const actor = command.actor.username;
      const level = command.level ?? row.level;
      await transaction.setOverride({
        playerId: command.playerId,
        level: command.level,
        previousLevel: row.overrideLevel,
        actor,
        reason,
        at,
      });
      await transaction.addHistory({
        playerId: command.playerId,
        fromLevel: row.overrideLevel ?? row.level,
        toLevel: level,
        score: row.score,
        cause: command.level === null ? 'OVERRIDE_CLEARED' : 'OVERRIDE_SET',
        actor,
        reason,
        at,
      });
      return { kind: 'APPLIED', level, overrideLevel: command.level, score: row.score };
    });
  }
}
