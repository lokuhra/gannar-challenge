import {
  expectedPayout,
  formatMoney,
  parseMoney,
  parseOdds,
  RuleSetSchema,
  type ReserveRequest,
  type ReserveResponse,
  type RuleSet,
  type Selection,
} from 'contracts';
import type { Pool } from 'pg';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import { ReserveService, type ReserveOutcome } from '../../src/wallet/reserve.service';
import type { ActiveRuleSet, RuleSetSource } from '../../src/wallet/rule-set.source';

let requestSequence = 0;

/** A unique reserveId per call, so tests in one file never collide. */
export function nextReserveId(prefix = 'R'): string {
  requestSequence += 1;
  return `${prefix}-${String(requestSequence)}-${String(Date.now())}`;
}

/** Selection on `eventId` with the given odds, pre-match. */
export function selection(
  eventId: string,
  odds = '2.00',
  overrides: Partial<Selection> = {},
): Selection {
  return { eventId, market: 'Match winner', odds, isLive: false, ...overrides };
}

/** Exact payout the contract helper expects for `stake` over `selections` (D101). */
export function payoutFor(stake: string, selections: readonly Selection[]): string {
  return formatMoney(
    expectedPayout(
      parseMoney(stake),
      selections.map((item) => parseOdds(item.odds)),
    ),
  );
}

export interface ReserveDraft {
  readonly playerId: string;
  readonly stake?: string;
  readonly selections?: readonly Selection[];
  readonly potentialPayout?: string;
  readonly currency?: string;
  readonly reserveId?: string;
}

/** A valid reserve request: 10.00 at odds 2.00 on one event unless overridden. */
export function reserveRequest(draft: ReserveDraft): ReserveRequest {
  const stake = draft.stake ?? '10.00';
  const selections = [...(draft.selections ?? [selection('E-1')])];
  return {
    reserveId: draft.reserveId ?? nextReserveId(),
    playerId: draft.playerId,
    currency: draft.currency ?? 'USD',
    stake,
    potentialPayout: draft.potentialPayout ?? payoutFor(stake, selections),
    selections,
  };
}

/** Reads a stored rule set (validated) by version. */
export async function loadRuleSet(pool: Pool, version: number): Promise<RuleSet> {
  const { rows } = await pool.query<{ rules: unknown }>(
    'SELECT rules FROM rule_sets WHERE version = $1',
    [version],
  );
  return RuleSetSchema.parse(rows[0]?.rules);
}

/** Publishes rule set `version` as v1 with `change` applied (test-only shortcut of T09). */
export async function publishRuleSet(
  pool: Pool,
  version: number,
  change: (rules: RuleSet) => RuleSet,
): Promise<void> {
  const rules = change(await loadRuleSet(pool, 1));
  await pool.query(
    `INSERT INTO rule_sets (version, rules, published_by, reason) VALUES ($1, $2, 'test', 'test')`,
    [version, JSON.stringify(rules)],
  );
}

/** Rule-set source pinned to one stored version. */
export function fixedRuleSet(pool: Pool, version: number): RuleSetSource {
  let cached: ActiveRuleSet | undefined;
  return {
    async current(): Promise<ActiveRuleSet> {
      cached ??= { version, rules: await loadRuleSet(pool, version) };
      return cached;
    },
  };
}

/** The reserve service wired to `pool`, using rule set `version` (default v1). */
export function reserveServiceFor(pool: Pool, version = 1): ReserveService {
  return new ReserveService(new ReserveRepository(pool), fixedRuleSet(pool, version));
}

/** Unwraps a decided (or replayed) outcome; fails the test on a conflict. */
export function decided(outcome: ReserveOutcome): ReserveResponse {
  if (outcome.kind === 'CONFLICT') throw new Error('unexpected idempotency conflict');
  return outcome.response;
}

/** Reserves and returns the response (fails on conflict). */
export async function reserve(
  service: ReserveService,
  request: ReserveRequest,
): Promise<ReserveResponse> {
  return decided(await service.reserve(request));
}

export interface WalletState {
  readonly balance: bigint;
  readonly held: bigint;
  readonly exposure: bigint;
}

export async function walletState(pool: Pool, playerId: string): Promise<WalletState> {
  const { rows } = await pool.query<{ balance: string; held: string; exposure: string }>(
    'SELECT balance, held, exposure FROM wallets WHERE player_id = $1',
    [playerId],
  );
  const row = rows[0];
  if (!row) throw new Error(`no wallet for ${playerId}`);
  return { balance: BigInt(row.balance), held: BigInt(row.held), exposure: BigInt(row.exposure) };
}

/** Number of rows in `table` for one player (ledger, bets, decisions). */
export async function countRows(
  pool: Pool,
  table: 'ledger' | 'bets' | 'decisions',
  playerId: string,
): Promise<number> {
  const queries = {
    ledger: 'SELECT count(*)::int AS n FROM ledger WHERE player_id = $1',
    bets: 'SELECT count(*)::int AS n FROM bets WHERE player_id = $1',
    decisions: 'SELECT count(*)::int AS n FROM decisions WHERE player_id = $1',
  } as const;
  const { rows } = await pool.query<{ n: number }>(queries[table], [playerId]);
  return rows[0]?.n ?? 0;
}

/** Sum of event liability used on `eventId` across its shards, in cents. */
export async function eventLiabilityUsed(pool: Pool, eventId: string): Promise<bigint> {
  const { rows } = await pool.query<{ used: string }>(
    'SELECT coalesce(sum(used), 0)::text AS used FROM event_liability WHERE event_id = $1',
    [eventId],
  );
  return BigInt(rows[0]?.used ?? '0');
}

/** Ledger invariant of spec 003: balance = opening + sum(balance_delta), held = sum(held_delta). */
export async function isLedgerConsistent(pool: Pool, playerId: string): Promise<boolean> {
  const { rows } = await pool.query<{ ok: boolean }>(
    `SELECT w.balance = w.opening_balance + coalesce(sum(l.balance_delta), 0)
            AND w.held = coalesce(sum(l.held_delta), 0) AS ok
     FROM wallets w LEFT JOIN ledger l ON l.player_id = w.player_id
     WHERE w.player_id = $1
     GROUP BY w.player_id, w.balance, w.opening_balance, w.held`,
    [playerId],
  );
  return rows[0]?.ok ?? false;
}

/** Sets the stored (or override) level of a player, as T10 would. */
export async function setPlayerLevel(
  pool: Pool,
  playerId: string,
  level: 'LOW' | 'MEDIUM' | 'HIGH' | 'BLOCKED',
  isOverride = false,
): Promise<void> {
  if (isOverride) {
    await pool.query(
      `INSERT INTO player_risk (player_id, override_level, override_reason, override_by, override_at)
       VALUES ($1, $2, 'test', 'test', now())
       ON CONFLICT (player_id) DO UPDATE SET override_level = $2, override_reason = 'test',
         override_by = 'test', override_at = now()`,
      [playerId, level],
    );
    return;
  }
  await pool.query(
    `INSERT INTO player_risk (player_id, level) VALUES ($1, $2)
     ON CONFLICT (player_id) DO UPDATE SET level = $2`,
    [playerId, level],
  );
}

/** Money string of `cents`, for readable assertions. */
export const money = (cents: bigint): string => formatMoney(cents);
