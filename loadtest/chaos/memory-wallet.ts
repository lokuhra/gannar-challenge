// In-memory stand-in for the wallet API, used by crash-mid-batch.test.ts to prove that the crash
// harness (provider + replay + verdict) detects lost and duplicated money (conventions/13). It
// mirrors the money model of spec 003 for reserve/debit/settle: an idempotent mode (one stored
// answer per operation key, like claim_operation) and a naive mode (no key, no terminal-state
// guard, like naive-settle.sql). `fault` decides per call whether the wallet is down (nothing
// applied, no answer) or crashes after the commit (applied, answer lost).
import { cents, type Call, type Plan } from './plan.ts';
import type { Answer, Transport } from './provider.ts';
import type { WalletRow, WalletSide } from './verdict.ts';

export type Fault = 'none' | 'down' | 'crash-after-commit';

interface Bet {
  readonly playerId: string;
  readonly stake: bigint;
  readonly potentialPayout: bigint;
  state: 'RESERVED' | 'DEBITED' | 'SETTLED';
  isCharged: boolean;
  result: string | null;
  payout: bigint;
}

interface LedgerRow {
  readonly reserveId: string;
  readonly playerId: string;
  readonly kind: 'HOLD' | 'DEBIT' | 'PAYOUT' | 'REFUND' | 'RELEASE';
  readonly balanceDelta: bigint;
  readonly heldDelta: bigint;
}

interface Wallet {
  readonly opening: bigint;
  balance: bigint;
  held: bigint;
  exposure: bigint;
}

type Body = Readonly<Record<string, unknown>>;
const field = (body: Body, name: string): string => String(body[name]);

export class MemoryWallet {
  readonly wallets = new Map<string, Wallet>();
  readonly bets = new Map<string, Bet>();
  readonly ledger: LedgerRow[] = [];
  readonly operations = new Map<string, Record<string, unknown>>();
  readonly isNaive: boolean;
  readonly fault: (call: Call) => Fault;

  constructor(plan: Plan, options: { isNaive: boolean; fault: (call: Call) => Fault }) {
    this.isNaive = options.isNaive;
    this.fault = options.fault;
    for (const player of plan.players) {
      this.wallets.set(player.playerId, {
        opening: player.opening,
        balance: player.opening,
        held: 0n,
        exposure: 0n,
      });
    }
  }

  readonly transport: Transport = (call) => Promise.resolve(this.handle(call));

  private handle(call: Call): Answer {
    const fault = this.fault(call);
    if (fault === 'down') return { kind: 'unanswered', reason: 'HTTP 502' };
    const answer = this.apply(call);
    return fault === 'crash-after-commit'
      ? { kind: 'unanswered', reason: 'socket hang up' }
      : answer;
  }

  private apply(call: Call): Answer {
    const stored = this.operations.get(call.key);
    if (stored !== undefined && !this.isNaive) {
      return { kind: 'answered', status: 200, body: { ...stored, idempotentReplay: true } };
    }
    const reserveId = field(call.body, 'reserveId');
    const body = call.key.startsWith('RESERVE:')
      ? this.reserve(reserveId, call.body)
      : call.key.startsWith('DEBIT:')
        ? this.debit(reserveId)
        : this.settle(reserveId, call.body);
    if (body === null) return { kind: 'answered', status: 409, body: { code: 'INVALID_STATE' } };
    const response = { reserveId, ...body, idempotentReplay: false };
    if (!this.isNaive || !call.key.startsWith('SETTLE:')) this.operations.set(call.key, response);
    return { kind: 'answered', status: 200, body: response };
  }

  private post(reserveId: string, row: Omit<LedgerRow, 'reserveId' | 'playerId'>): void {
    const bet = this.bets.get(reserveId);
    const wallet = bet ? this.wallets.get(bet.playerId) : undefined;
    if (!bet || !wallet) throw new Error(`unknown bet ${reserveId}`);
    this.ledger.push({ reserveId, playerId: bet.playerId, ...row });
    wallet.balance += row.balanceDelta;
    wallet.held += row.heldDelta;
  }

  private reserve(reserveId: string, body: Body): Record<string, unknown> {
    const stake = cents(field(body, 'stake'));
    const potentialPayout = cents(field(body, 'potentialPayout'));
    const playerId = field(body, 'playerId');
    this.bets.set(reserveId, {
      playerId,
      stake,
      potentialPayout,
      state: 'RESERVED',
      isCharged: false,
      result: null,
      payout: 0n,
    });
    this.post(reserveId, { kind: 'HOLD', balanceDelta: 0n, heldDelta: stake });
    const wallet = this.wallets.get(playerId);
    if (wallet) wallet.exposure += potentialPayout - stake;
    return { decision: 'ACCEPTED' };
  }

  private charge(reserveId: string, bet: Bet): void {
    this.post(reserveId, { kind: 'DEBIT', balanceDelta: -bet.stake, heldDelta: -bet.stake });
    bet.isCharged = true;
  }

  private debit(reserveId: string): Record<string, unknown> | null {
    const bet = this.bets.get(reserveId);
    if (!bet) return null;
    if (bet.isCharged) return { outcome: 'ALREADY_APPLIED' };
    this.charge(reserveId, bet);
    bet.state = 'DEBITED';
    return { outcome: 'APPLIED' };
  }

  private settle(reserveId: string, body: Body): Record<string, unknown> | null {
    const bet = this.bets.get(reserveId);
    if (!bet) return null;
    const payout = cents(field(body, 'payout'));
    if (bet.state === 'SETTLED') {
      // Only the naive mode gets here: the result is applied again.
      if (payout > 0n)
        this.post(reserveId, { kind: 'PAYOUT', balanceDelta: payout, heldDelta: 0n });
      return { outcome: 'APPLIED' };
    }
    const result = field(body, 'result');
    if (result === 'VOID') {
      this.post(
        reserveId,
        bet.isCharged
          ? { kind: 'REFUND', balanceDelta: bet.stake, heldDelta: 0n }
          : { kind: 'RELEASE', balanceDelta: 0n, heldDelta: -bet.stake },
      );
    } else {
      if (!bet.isCharged) this.charge(reserveId, bet);
      if (payout > 0n)
        this.post(reserveId, { kind: 'PAYOUT', balanceDelta: payout, heldDelta: 0n });
    }
    const wallet = this.wallets.get(bet.playerId);
    if (wallet) wallet.exposure -= bet.potentialPayout - bet.stake;
    Object.assign(bet, { state: 'SETTLED', result, payout });
    return { outcome: 'APPLIED' };
  }

  /** The same facts wallet-side.ts reads from Postgres. */
  side(): WalletSide {
    const wallets = new Map<string, WalletRow>();
    for (const [playerId, wallet] of this.wallets) {
      const rows = this.ledger.filter((row) => row.playerId === playerId);
      wallets.set(playerId, {
        balance: wallet.balance,
        held: wallet.held,
        exposure: wallet.exposure,
        ledgerBalance: wallet.opening + rows.reduce((sum, row) => sum + row.balanceDelta, 0n),
        ledgerHeld: rows.reduce((sum, row) => sum + row.heldDelta, 0n),
      });
    }
    const pairs = new Map<string, number>();
    for (const row of this.ledger)
      pairs.set(
        `${row.reserveId}/${row.kind}`,
        (pairs.get(`${row.reserveId}/${row.kind}`) ?? 0) + 1,
      );
    const bets = [...this.bets.entries()];
    const paidOf = (reserveId: string): bigint =>
      this.ledger
        .filter((row) => row.reserveId === reserveId && row.kind === 'PAYOUT')
        .reduce((sum, row) => sum + row.balanceDelta, 0n);
    const settledWith = (result: string): number =>
      bets.filter(([, bet]) => bet.state === 'SETTLED' && bet.result === result).length;
    const keysOf = (prefix: string): number =>
      [...this.operations.keys()].filter((key) => key.startsWith(prefix)).length;
    return {
      wallets,
      settled: { WON: settledWith('WON'), LOST: settledWith('LOST'), VOID: settledWith('VOID') },
      openBets: bets.filter(([, bet]) => bet.state !== 'SETTLED').length,
      payouts: this.ledger
        .filter((row) => row.kind === 'PAYOUT')
        .reduce((sum, row) => sum + row.balanceDelta, 0n),
      duplicateLedgerRows: [...pairs.values()].filter((count) => count > 1).length,
      payoutMismatches: bets.filter(([reserveId, bet]) => paidOf(reserveId) !== bet.payout).length,
      settleKeys: keysOf('SETTLE:'),
      debitKeys: keysOf('DEBIT:'),
      eventLiability: [...this.wallets.values()].reduce((sum, wallet) => sum + wallet.exposure, 0n),
      parkedOrDeadLettered: 0,
      risk: {
        pending: 0,
        reserves: bets.length,
        settles: settledWith('WON') + settledWith('LOST'),
      },
      server: { status: 'OK', mismatches: 0, negativeBalances: 0, exposureBreaches: 0 },
    };
  }
}
