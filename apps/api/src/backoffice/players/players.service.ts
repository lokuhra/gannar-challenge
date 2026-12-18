import { HttpStatus } from '@nestjs/common';
import {
  formatMoney,
  PlayerIdSchema,
  SignalValueSchema,
  type PlayerRiskDetail,
  type PlayerRiskSummary,
  type PlayerSort,
  type RiskLevel,
  type SignalCode,
  type SignalValue,
} from 'contracts';
import { z } from 'zod';
import { ApiException } from '../../http/api-exception';
import { assertNever } from '../assert-never';
import { effectiveLimits } from '../../risk/levels';
import type {
  OverrideCommand,
  OverrideOutcome,
  OverrideService,
} from '../../risk/override.service';
import type { RulesService } from '../../rules/rules.service';
import { toDecisionSummary } from '../decisions/decisions.service';
import { decodeCursor, pageFrom, type Page } from '../paging';
import type {
  PlayerCursor,
  PlayerOverrideRow,
  PlayerRow,
  PlayersRepository,
} from './players.repository';

export interface PlayerQuery {
  readonly level?: RiskLevel | undefined;
  readonly isRisky?: boolean | undefined;
  readonly search?: string | undefined;
  readonly sort: PlayerSort;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

/** Outcome of an override as seen by the controller: the detail after the change, or why not. */
export type PlayerOverrideOutcome =
  | { readonly kind: 'APPLIED'; readonly detail: PlayerRiskDetail }
  | Exclude<OverrideOutcome, { readonly kind: 'APPLIED' }>;

/** Signal codes shown in the table: the ones scoring points, highest first. */
const TOP_SIGNALS = 3;
/** Rows of level history and decisions on the detail page. */
const HISTORY_ROWS = 50;
const RECENT_DECISIONS = 20;

const SignalsSchema = z.array(SignalValueSchema);
const CursorSchema = z.strictObject({
  sortValue: z.string().regex(/^-?\d{1,19}$/),
  playerId: PlayerIdSchema,
});

/** Stored signals (written by the risk engine, T10); anything unreadable shows as none. */
function signalsOf(row: PlayerRow): SignalValue[] {
  const parsed = SignalsSchema.safeParse(row.signals);
  return parsed.success ? parsed.data : [];
}

function topSignalsOf(signals: readonly SignalValue[]): SignalCode[] {
  return signals
    .filter((signal) => signal.points > 0)
    .sort((left, right) => right.points - left.points)
    .slice(0, TOP_SIGNALS)
    .map((signal) => signal.code);
}

function toSummary(row: PlayerRow): PlayerRiskSummary {
  const balance = BigInt(row.balance);
  const held = BigInt(row.held);
  return {
    playerId: row.player_id,
    displayName: row.display_name,
    isRisky: row.level !== 'LOW',
    level: row.level,
    isLevelOverridden: row.is_overridden,
    score: row.score,
    topSignals: topSignalsOf(signalsOf(row)),
    requestsAnalysed: row.requests,
    acceptedCount: row.accepted,
    rejectedCount: row.rejected,
    balance: {
      playerId: row.player_id,
      currency: row.currency,
      total: formatMoney(balance),
      held: formatMoney(held),
      available: formatMoney(balance - held),
    },
    openExposure: formatMoney(BigInt(row.exposure)),
    lastActivityAt: row.last_activity?.toISOString() ?? null,
  };
}

function toOverride(row: PlayerOverrideRow | undefined): PlayerRiskDetail['override'] {
  if (!row?.override_level || !row.override_reason || !row.override_by || !row.override_at) {
    return null;
  }
  return {
    level: row.override_level,
    reason: row.override_reason,
    setBy: row.override_by,
    setAt: row.override_at.toISOString(),
  };
}

const playerNotFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Player not found');

const cursorOf = (row: PlayerRow): PlayerCursor => ({
  sortValue: row.sort_value,
  playerId: row.player_id,
});

/** Players with their risk level, signals and activity for the back office (spec 004). */
export class PlayersService {
  constructor(
    private readonly repository: PlayersRepository,
    private readonly rules: RulesService,
    private readonly overrides: OverrideService,
  ) {}

  async list(query: PlayerQuery): Promise<Page<PlayerRiskSummary>> {
    const cursor =
      query.cursor === undefined ? undefined : decodeCursor(CursorSchema, query.cursor);
    const rows = await this.repository.list(query, query.limit + 1, cursor);
    return pageFrom(rows, query.limit, toSummary, cursorOf);
  }

  /** Risk detail of one player; undefined for an unknown (or malformed) id. */
  async detail(playerId: string): Promise<PlayerRiskDetail | undefined> {
    if (!PlayerIdSchema.safeParse(playerId).success) return undefined;
    const row = await this.repository.find(playerId);
    if (!row) return undefined;
    const [active, override, history, decisions, topups] = await Promise.all([
      this.rules.active(),
      this.repository.findOverride(playerId),
      this.repository.levelHistory(playerId, HISTORY_ROWS),
      this.repository.recentDecisions(playerId, RECENT_DECISIONS),
      this.repository.topups(playerId, HISTORY_ROWS),
    ]);
    return {
      ...toSummary(row),
      signals: signalsOf(row),
      // The limits the next bet of this player meets (spec 002 levels table, D103 rounding).
      effectiveLimits: effectiveLimits(active.rules, row.level),
      override: toOverride(override),
      levelHistory: history.map((entry) => ({
        level: entry.level,
        score: entry.score,
        changedAt: entry.changed_at.toISOString(),
      })),
      recentDecisions: decisions.map(toDecisionSummary),
      topups: topups.map((entry) => ({
        amount: formatMoney(BigInt(entry.amount)),
        balanceAfter: formatMoney(BigInt(entry.balance_after)),
        createdAt: entry.created_at.toISOString(),
      })),
    };
  }

  /** Sets or clears the override (spec 002 CA-8) and answers with the detail after the change. */
  async setOverride(command: OverrideCommand): Promise<PlayerOverrideOutcome> {
    if (!PlayerIdSchema.safeParse(command.playerId).success) return { kind: 'NOT_FOUND' };
    const outcome = await this.overrides.setOverride(command);
    if (outcome.kind !== 'APPLIED') return outcome;
    const detail = await this.detail(command.playerId);
    if (!detail) return { kind: 'NOT_FOUND' };
    return { kind: 'APPLIED', detail };
  }

  /** {@link detail} for HTTP: the player, or 404 NOT_FOUND. */
  async requireDetail(playerId: string): Promise<PlayerRiskDetail> {
    const detail = await this.detail(playerId);
    if (!detail) throw playerNotFound();
    return detail;
  }

  /** {@link setOverride} for HTTP: the detail after the change, or the contract error. */
  async applyOverride(command: OverrideCommand): Promise<PlayerRiskDetail> {
    const outcome = await this.setOverride(command);
    switch (outcome.kind) {
      case 'APPLIED':
        return outcome.detail;
      case 'INVALID':
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_FAILED',
          'Override is invalid',
          outcome.issues,
        );
      case 'FORBIDDEN':
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Role not allowed');
      case 'NOT_FOUND':
        throw playerNotFound();
      default:
        return assertNever(outcome);
    }
  }
}
