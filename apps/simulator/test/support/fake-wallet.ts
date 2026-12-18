import {
  formatMoney,
  parseMoney,
  type Balance,
  type CreateDemoPlayersRequest,
  type DebitRequest,
  type ReserveRequest,
  type SettleRequest,
} from 'contracts';
import type { Clock } from '../../src/clock';
import type { HttpRequest, HttpResponse, Transport } from '../../src/transport';

interface Wallet {
  playerId: string;
  currency: string;
  opening: bigint;
  total: bigint;
  held: bigint;
}

interface Bet {
  request: ReserveRequest;
  state: 'RESERVED' | 'DEBITED' | 'SETTLED';
  reserveResponse: Record<string, unknown>;
}

export interface FakeWalletOptions {
  clock: Clock;
  /** A wallet without idempotency: every debit charges again (the bug the chaos test must catch). */
  naive?: boolean;
  stakeCapMinor?: bigint;
}

export interface FakeWallet {
  transport: Transport;
  /** Chronological log of every wallet request that reached the API. */
  log: { at: number; method: string; path: string; body: unknown }[];
  /** Times a settle arrived while the bet was still only RESERVED. */
  settleBeforeDebit: () => number;
  ledgerChargesPerReserve: () => Map<string, number>;
}

/** A naive wallet can go negative; that is rendered with a sign so the schema check flags it. */
function signed(minor: bigint): string {
  return minor < 0n ? `-${formatMoney(-minor)}` : formatMoney(minor);
}

function balance(wallet: Wallet): Balance {
  return {
    playerId: wallet.playerId,
    currency: wallet.currency,
    total: signed(wallet.total),
    held: signed(wallet.held),
    available: signed(wallet.total - wallet.held),
  };
}

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): HttpResponse => ({
  status,
  headers,
  body,
});

// eslint-disable-next-line max-lines-per-function
export function createFakeWallet(options: FakeWalletOptions): FakeWallet {
  const { clock, naive = false, stakeCapMinor = 50_000n } = options;
  const wallets = new Map<string, Wallet>();
  const bets = new Map<string, Bet>();
  const charges = new Map<string, number>();
  const payouts = new Map<string, bigint>();
  const log: FakeWallet['log'] = [];
  let early = 0;

  const charge = (reserveId: string, wallet: Wallet, stake: bigint): void => {
    wallet.total -= stake;
    charges.set(reserveId, (charges.get(reserveId) ?? 0) + 1);
  };

  const reserve = (request: ReserveRequest): HttpResponse => {
    const existing = bets.get(request.reserveId);
    if (existing && !naive) {
      return json(200, { ...existing.reserveResponse, idempotentReplay: true });
    }
    const wallet = wallets.get(request.playerId);
    const stake = parseMoney(request.stake);
    const reasonCodes: string[] = [];
    if (!wallet) reasonCodes.push('UNKNOWN_PLAYER');
    else if (stake > stakeCapMinor) reasonCodes.push('STAKE_ABOVE_MAX');
    else if (wallet.total - wallet.held < stake) reasonCodes.push('INSUFFICIENT_FUNDS');
    const accepted = wallet !== undefined && reasonCodes.length === 0;
    if (accepted) wallet.held += stake;
    const response = {
      reserveId: request.reserveId,
      decisionId: '00000000-0000-4000-8000-000000000001',
      decision: accepted ? 'ACCEPTED' : 'REJECTED',
      reasonCodes,
      riskLevel: 'LOW',
      ruleSetVersion: 1,
      balance: wallet
        ? balance(wallet)
        : {
            playerId: request.playerId,
            currency: 'EUR',
            total: '0.00',
            held: '0.00',
            available: '0.00',
          },
      idempotentReplay: false,
      decidedAt: new Date().toISOString(),
    };
    if (accepted)
      bets.set(request.reserveId, { request, state: 'RESERVED', reserveResponse: response });
    return json(200, response);
  };

  const operation = (bet: Bet, wallet: Wallet, kind: string, applied: boolean): HttpResponse =>
    json(200, {
      reserveId: bet.request.reserveId,
      operation: kind,
      outcome: applied ? 'APPLIED' : 'ALREADY_APPLIED',
      betState: bet.state,
      balance: balance(wallet),
      idempotentReplay: !applied,
      processedAt: new Date().toISOString(),
    });

  const applyDebit = (bet: Bet, wallet: Wallet): void => {
    const stake = parseMoney(bet.request.stake);
    wallet.held -= stake;
    charge(bet.request.reserveId, wallet, stake);
    bet.state = 'DEBITED';
  };

  const debit = (request: DebitRequest): HttpResponse => {
    const bet = bets.get(request.reserveId);
    const wallet = wallets.get(request.playerId);
    if (!bet || !wallet) return json(404, { code: 'NOT_FOUND', message: 'unknown reserve' });
    if (bet.state === 'RESERVED') {
      applyDebit(bet, wallet);
      return operation(bet, wallet, 'DEBIT', true);
    }
    if (naive) {
      charge(request.reserveId, wallet, parseMoney(bet.request.stake));
      return operation(bet, wallet, 'DEBIT', true);
    }
    return operation(bet, wallet, 'DEBIT', false);
  };

  const settle = (request: SettleRequest): HttpResponse => {
    const bet = bets.get(request.reserveId);
    const wallet = wallets.get(request.playerId);
    if (!bet || !wallet) return json(404, { code: 'NOT_FOUND', message: 'unknown reserve' });
    if (bet.state === 'SETTLED') {
      if (naive) wallet.total += parseMoney(request.payout);
      return operation(bet, wallet, 'SETTLE', false);
    }
    if (bet.state === 'RESERVED') {
      early += 1;
      applyDebit(bet, wallet);
    }
    const payout = parseMoney(request.payout);
    wallet.total += payout;
    payouts.set(request.reserveId, payout);
    bet.state = 'SETTLED';
    return operation(bet, wallet, 'SETTLE', true);
  };

  const createPlayers = (request: CreateDemoPlayersRequest): HttpResponse => {
    const created = request.players.map((player) => {
      const opening = parseMoney(player.openingBalance);
      const wallet = wallets.get(player.playerId) ?? {
        playerId: player.playerId,
        currency: player.currency,
        opening,
        total: opening,
        held: 0n,
      };
      wallets.set(player.playerId, wallet);
      return {
        playerId: player.playerId,
        displayName: player.displayName,
        profile: player.profile ?? 'casual',
        balance: balance(wallet),
      };
    });
    return json(201, created);
  };

  const reconciliation = (): HttpResponse => {
    let mismatches = 0;
    let negative = 0;
    for (const wallet of wallets.values()) {
      if (wallet.total < 0n || wallet.held < 0n) negative += 1;
    }
    for (const count of charges.values()) if (count > 1) mismatches += 1;
    for (const wallet of wallets.values()) {
      let expected = wallet.opening;
      for (const [reserveId, bet] of bets) {
        if (bet.request.playerId !== wallet.playerId) continue;
        if (charges.has(reserveId)) expected -= parseMoney(bet.request.stake);
        expected += payouts.get(reserveId) ?? 0n;
      }
      if (expected !== wallet.total) mismatches += 1;
    }
    return json(200, {
      status: mismatches === 0 && negative === 0 ? 'OK' : 'MISMATCH',
      checkedAt: new Date().toISOString(),
      walletsChecked: wallets.size,
      mismatches,
      negativeBalances: negative,
      exposureBreaches: 0,
    });
  };

  const route = (request: HttpRequest): HttpResponse => {
    const { method, path } = request;
    if (method === 'POST' && path === '/v1/backoffice/auth/login') {
      return json(
        200,
        { username: 'operator', role: 'operator' },
        { 'set-cookie': '__Host-bo_session=abc; Path=/; HttpOnly' },
      );
    }
    if (method === 'GET' && path === '/v1/backoffice/reconciliation') {
      return request.headers?.['cookie']?.includes('__Host-bo_session=abc') === true
        ? reconciliation()
        : json(401, { code: 'UNAUTHORIZED', message: 'login first' });
    }
    if (method === 'POST' && path === '/v1/demo/players')
      return createPlayers(request.body as CreateDemoPlayersRequest);
    const walletMatch = /^\/v1\/demo\/players\/([^/]+)\/wallet$/.exec(path);
    if (method === 'GET' && walletMatch) {
      const wallet = wallets.get(walletMatch[1] ?? '');
      return wallet
        ? json(200, balance(wallet))
        : json(404, { code: 'NOT_FOUND', message: 'no player' });
    }
    if (method === 'POST' && path === '/v1/wallet/reserve')
      return reserve(request.body as ReserveRequest);
    if (method === 'POST' && path === '/v1/wallet/debit')
      return debit(request.body as DebitRequest);
    if (method === 'POST' && path === '/v1/wallet/settle')
      return settle(request.body as SettleRequest);
    return json(404, { code: 'NOT_FOUND', message: path });
  };

  const transport: Transport = async (request) => {
    log.push({ at: clock.now(), method: request.method, path: request.path, body: request.body });
    await clock.sleep(5 + (log.length % 7));
    return route(request);
  };

  return {
    transport,
    log,
    settleBeforeDebit: () => early,
    ledgerChargesPerReserve: () => new Map(charges),
  };
}
