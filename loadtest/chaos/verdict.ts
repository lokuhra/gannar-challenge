// The verdict of the crash test (T15, spec 003 CA-8): provider-side checks (every result answered,
// replays answered with the stored response), wallet-side checks (an assertReconciled-equivalent
// over the stack: ledger vs wallets, no negative balance, exactly-once ledger rows and payouts,
// liability back to zero) and the two-sided reconciliation (provider expectation vs wallet).
// Pure: the facts are gathered elsewhere (SQL on the stack, or an in-memory wallet in Vitest).
import { expectedLedger, expectedTotals, money, type Plan } from './plan.ts';
import type { DeliveryLog } from './provider.ts';

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface WalletRow {
  /** Integer cents. */
  readonly balance: bigint;
  readonly held: bigint;
  readonly exposure: bigint;
  /** opening + sum(ledger balance deltas), sum(ledger held deltas). */
  readonly ledgerBalance: bigint;
  readonly ledgerHeld: bigint;
}

/** What the wallet side holds for the run's players and bets. */
export interface WalletSide {
  readonly wallets: ReadonlyMap<string, WalletRow>;
  readonly settled: { readonly WON: number; readonly LOST: number; readonly VOID: number };
  readonly openBets: number;
  /** Sum of PAYOUT ledger rows of the run, integer cents. */
  readonly payouts: bigint;
  /** (reserveId, ledger kind) pairs with more than one row: a money movement applied twice. */
  readonly duplicateLedgerRows: number;
  /** Bets whose PAYOUT rows do not add up to the bet's stored payout. */
  readonly payoutMismatches: number;
  /** Operation keys stored with a 200 answer, per kind; at most one row per key by design. */
  readonly settleKeys: number;
  readonly debitKeys: number;
  /** Open liability left for the run's events (everything is settled, so 0). */
  readonly eventLiability: bigint;
  readonly parkedOrDeadLettered: number;
  /**
   * Risk counters of the run's players (T56, D145): events still in the outbox after the sweeper
   * had its time, reserves counted (sum of `stakeSample`) and WON/LOST settles counted.
   */
  readonly risk: {
    readonly pending: number;
    readonly reserves: number;
    readonly settles: number;
  };
  /** The API's own reconciliation (GET /v1/backoffice/reconciliation); null if unreadable. */
  readonly server: {
    readonly status: string;
    readonly mismatches: number;
    readonly negativeBalances: number;
    readonly exposureBreaches: number;
  } | null;
}

const check = (name: string, ok: boolean, detail: string): Check => ({ name, ok, detail });

/** Provider side: everything answered, nothing refused, every re-send answered as a replay. */
export function providerChecks(log: DeliveryLog): Check[] {
  const all = [...log.deliveries.values()];
  const unanswered = all.filter((d) => d.answer?.kind !== 'answered').length;
  const refusals = new Map<string, number>();
  for (const delivery of all) {
    const answer = delivery.answer;
    if (answer?.kind !== 'answered' || answer.status < 300) continue;
    const label = `${answer.status.toString()} ${typeof answer.body['code'] === 'string' ? answer.body['code'] : ''}`;
    refusals.set(label, (refusals.get(label) ?? 0) + 1);
  }
  const replays = all.flatMap((d) => d.replayAnswers);
  const badReplays = replays.filter(
    (answer) =>
      answer.kind === 'answered' &&
      (answer.status !== 200 || answer.body['idempotentReplay'] !== true),
  ).length;
  return [
    check('provider: every call answered', unanswered === 0, `${unanswered.toString()} unanswered`),
    check(
      'provider: no call refused',
      refusals.size === 0,
      refusals.size === 0 ? 'none' : JSON.stringify(Object.fromEntries(refusals)),
    ),
    check(
      'provider: re-sent answered calls get the stored response (idempotentReplay)',
      badReplays === 0,
      `${replays.length.toString()} re-sent, ${badReplays.toString()} not a replay`,
    ),
  ];
}

/** Two-sided reconciliation (the simulator's, D905): provider expectation vs wallet, per player. */
export function twoSidedCheck(plan: Plan, side: WalletSide): Check {
  const expected = expectedTotals(plan);
  const wrong: string[] = [];
  let expectedSum = 0n;
  let actualSum = 0n;
  for (const [playerId, total] of expected) {
    const row = side.wallets.get(playerId);
    expectedSum += total;
    actualSum += row?.balance ?? 0n;
    if (row?.balance !== total || row.held !== 0n) {
      wrong.push(
        `${playerId}: expected ${money(total)}, wallet ${row ? money(row.balance) : 'missing'}`,
      );
    }
  }
  const sample = wrong.slice(0, 5).join('; ');
  return check(
    'two-sided: every wallet equals the provider expectation and holds nothing',
    wrong.length === 0,
    `${wrong.length.toString()} of ${expected.size.toString()} players differ; total expected ` +
      `${money(expectedSum)}, wallets ${money(actualSum)}${sample === '' ? '' : `; e.g. ${sample}`}`,
  );
}

function ledgerChecks(side: WalletSide): Check[] {
  const rows = [...side.wallets.values()];
  const offLedger = rows.filter((w) => w.balance !== w.ledgerBalance || w.held !== w.ledgerHeld);
  const negative = rows.filter((w) => w.balance < 0n || w.held < 0n || w.balance < w.held);
  return [
    check(
      'wallet: balance = opening + sum(ledger), held = sum(ledger holds)',
      offLedger.length === 0,
      `${offLedger.length.toString()} of ${rows.length.toString()} wallets off the ledger`,
    ),
    check(
      'wallet: no negative balance, held or available',
      negative.length === 0,
      `${negative.length.toString()} negative`,
    ),
    check(
      'wallet: no money movement applied twice (one ledger row per bet and kind)',
      side.duplicateLedgerRows === 0,
      `${side.duplicateLedgerRows.toString()} duplicated (bet, kind) pairs`,
    ),
  ];
}

/** Wallet side: an assertReconciled-equivalent over the run, plus exactly-once results. */
export function walletChecks(plan: Plan, side: WalletSide): Check[] {
  const want = expectedLedger(plan);
  const rows = [...side.wallets.values()];
  const exposed = rows.filter((w) => w.exposure !== 0n || w.held !== 0n).length;
  const server = side.server;
  return [
    check(
      'server reconciliation (GET /v1/backoffice/reconciliation) is clean',
      server !== null &&
        server.status === 'OK' &&
        server.mismatches === 0 &&
        server.negativeBalances === 0 &&
        server.exposureBreaches === 0,
      JSON.stringify(server),
    ),
    ...ledgerChecks(side),
    check(
      'wallet: every bet settled once with the provider result',
      side.openBets === 0 &&
        side.settled.WON === want.won &&
        side.settled.LOST === want.lost &&
        side.settled.VOID === want.voided,
      `open ${side.openBets.toString()}, settled ${JSON.stringify(side.settled)}, expected WON ${want.won.toString()} LOST ${want.lost.toString()} VOID ${want.voided.toString()}`,
    ),
    check(
      'wallet: payouts paid exactly once (sum and per bet)',
      side.payouts === want.payouts && side.payoutMismatches === 0,
      `paid ${money(side.payouts)}, expected ${money(want.payouts)}, ${side.payoutMismatches.toString()} bets off`,
    ),
    check(
      'wallet: one stored answer per operation key (SETTLE and DEBIT)',
      side.settleKeys === want.settled && side.debitKeys === want.settled,
      `SETTLE ${side.settleKeys.toString()}, DEBIT ${side.debitKeys.toString()}, expected ${want.settled.toString()} each`,
    ),
    check(
      'liability: player exposure, holds and event liability back to zero',
      exposed === 0 && side.eventLiability === 0n,
      `${exposed.toString()} wallets with exposure or holds, event liability ${money(side.eventLiability)}`,
    ),
    check(
      'risk counters: no event left in the outbox, every reserve and every WON/LOST settle counted once',
      side.risk.pending === 0 &&
        side.risk.reserves === plan.bets.length &&
        side.risk.settles === want.won + want.lost,
      `pending ${side.risk.pending.toString()}, reserves counted ${side.risk.reserves.toString()} of ${plan.bets.length.toString()}, settles counted ${side.risk.settles.toString()} of ${(want.won + want.lost).toString()}`,
    ),
    check(
      'nothing parked or dead-lettered',
      side.parkedOrDeadLettered === 0,
      `${side.parkedOrDeadLettered.toString()} rows`,
    ),
  ];
}

export function allChecks(plan: Plan, log: DeliveryLog, side: WalletSide): Check[] {
  return [...providerChecks(log), ...walletChecks(plan, side), twoSidedCheck(plan, side)];
}

export function renderChecks(checks: readonly Check[]): string {
  return checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`).join('\n');
}
