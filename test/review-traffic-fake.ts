// A small in-memory stand-in of the provider API (contracts/openapi.yaml) for the tests of
// scripts/review-traffic.ts. It follows the documented behaviour, and can be told to misbehave so the
// tests prove that the tool notices.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const FAKE_KEY = 'fake-provider-key-0123456789';
export const FAKE_OPERATOR = { username: 'operator', password: 'operator-password' };

export interface Faults {
  /** A settle replay pays again. */
  doublePayOnReplay?: boolean;
  /** Reserve accepts even without available funds. */
  overdraw?: boolean;
  /** A different payload under a used key is answered with the stored response. */
  ignoreConflicts?: boolean;
  /** Every n-th wallet request is answered 429 or 503 (alternating) without doing anything. */
  throttleEvery?: number;
  /** Every wallet request is answered 503. */
  alwaysOverloaded?: boolean;
  /** Every n-th debit is answered 500. */
  failDebitEvery?: number;
  /** The reconciliation reports a mismatch. */
  mismatch?: boolean;
}

export interface FakeApi {
  readonly url: string;
  readonly keysSeen: ReadonlySet<string>;
  close(): Promise<void>;
}

interface Wallet {
  total: number;
  held: number;
}

interface Bet {
  playerId: string;
  stake: number;
  potential: number;
  state: 'RESERVED' | 'DEBITED' | 'SETTLED' | 'CANCELLED';
}

interface Stored {
  payload: string;
  status: number;
  body: Record<string, unknown>;
}

interface Answer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

type Body = Record<string, unknown>;

const toCents = (value: unknown): number => Math.round(Number(value) * 100);
const money = (cents: number): string => (cents / 100).toFixed(2);
const error = (status: number, code: string): Answer => ({
  status,
  body: { code, message: code, requestId: 'fake' },
});

class FakeWallets {
  private readonly wallets = new Map<string, Wallet>();
  private readonly bets = new Map<string, Bet>();
  private readonly stored = new Map<string, Stored>();
  private readonly parked = new Map<string, Body>();
  private readonly faults: Faults;

  constructor(faults: Faults) {
    this.faults = faults;
  }

  createPlayers(players: Body[]): Answer {
    for (const player of players) {
      const id = String(player['playerId']);
      if (!this.wallets.has(id))
        this.wallets.set(id, { total: toCents(player['openingBalance']), held: 0 });
    }
    return { status: 201, body: players.map((p) => this.player(String(p['playerId']))) };
  }

  wallet(playerId: string): Answer {
    if (!this.wallets.has(playerId)) return error(404, 'NOT_FOUND');
    return { status: 200, body: this.balance(playerId) };
  }

  operate(operation: string, body: Body): Answer {
    const key = `${operation}:${String(body['reserveId'])}`;
    const payload = JSON.stringify(body);
    const known = this.stored.get(key);
    if (known !== undefined) {
      if (known.payload !== payload && this.faults.ignoreConflicts !== true)
        return error(409, 'IDEMPOTENCY_CONFLICT');
      if (operation === 'settle' && this.faults.doublePayOnReplay === true) this.payAgain(body);
      return { status: known.status, body: { ...known.body, idempotentReplay: true } };
    }
    const answer = this.apply(operation, body);
    if (answer.status < 300)
      this.stored.set(key, { payload, status: answer.status, body: answer.body as Body });
    return answer;
  }

  private apply(operation: string, body: Body): Answer {
    if (operation === 'reserve') return this.reserve(body);
    const bet = this.bets.get(String(body['reserveId']));
    if (bet === undefined) {
      this.parked.set(String(body['reserveId']), { ...body, operation });
      const parked = { reserveId: body['reserveId'], operation: operation.toUpperCase() };
      return { status: 202, body: { ...parked, status: 'PARKED', idempotentReplay: false } };
    }
    if (operation === 'debit') return this.debit(body, bet);
    if (operation === 'cancel') return this.cancel(body, bet);
    return this.settle(body, bet);
  }

  private reserve(body: Body): Answer {
    const playerId = String(body['playerId']);
    const wallet = this.wallets.get(playerId);
    const stake = toCents(body['stake']);
    const reasonCodes: string[] = [];
    if (wallet === undefined) reasonCodes.push('UNKNOWN_PLAYER');
    else if (stake > wallet.total - wallet.held && this.faults.overdraw !== true)
      reasonCodes.push('INSUFFICIENT_FUNDS');
    if (stake > 50_000) reasonCodes.push('STAKE_ABOVE_MAX');
    const accepted = reasonCodes.length === 0;
    if (accepted && wallet !== undefined) {
      wallet.held += stake;
      const potential = toCents(body['potentialPayout']);
      this.bets.set(String(body['reserveId']), {
        playerId,
        stake,
        potential,
        state: 'RESERVED',
      });
    }
    const response = {
      reserveId: body['reserveId'],
      decision: accepted ? 'ACCEPTED' : 'REJECTED',
      reasonCodes,
      balance: this.balance(playerId),
      idempotentReplay: false,
    };
    this.drain(String(body['reserveId']));
    return { status: 200, body: response };
  }

  private drain(reserveId: string): void {
    const event = this.parked.get(reserveId);
    const bet = this.bets.get(reserveId);
    if (event === undefined || bet === undefined) return;
    this.parked.delete(reserveId);
    if (event['operation'] === 'settle') this.settle(event, bet);
  }

  private debit(body: Body, bet: Bet): Answer {
    if (bet.state === 'SETTLED') return this.done(body, 'DEBIT', 'ALREADY_APPLIED');
    if (bet.state !== 'RESERVED' || toCents(body['amount']) !== bet.stake)
      return error(409, 'INVALID_STATE');
    this.charge(bet);
    bet.state = 'DEBITED';
    return this.done(body, 'DEBIT', 'APPLIED');
  }

  private settle(body: Body, bet: Bet): Answer {
    if (bet.state !== 'RESERVED' && bet.state !== 'DEBITED') return error(409, 'INVALID_STATE');
    if (bet.state === 'RESERVED') this.charge(bet);
    bet.state = 'SETTLED';
    this.walletOf(bet.playerId).total += toCents(body['payout']);
    return this.done(body, 'SETTLE', 'APPLIED');
  }

  private cancel(body: Body, bet: Bet): Answer {
    if (bet.state === 'RESERVED') this.walletOf(bet.playerId).held -= bet.stake;
    else if (bet.state === 'DEBITED') this.walletOf(bet.playerId).total += bet.stake;
    else return error(409, 'INVALID_STATE');
    bet.state = 'CANCELLED';
    return this.done(body, 'CANCEL', 'APPLIED');
  }

  private charge(bet: Bet): void {
    const wallet = this.walletOf(bet.playerId);
    wallet.total -= bet.stake;
    wallet.held -= bet.stake;
  }

  private payAgain(body: Body): void {
    this.walletOf(String(body['playerId'])).total += toCents(body['payout']);
  }

  private done(body: Body, operation: string, outcome: string): Answer {
    const bet = this.bets.get(String(body['reserveId']));
    return {
      status: 200,
      body: {
        reserveId: body['reserveId'],
        operation,
        outcome,
        betState: bet?.state,
        balance: this.balance(String(body['playerId'])),
        idempotentReplay: false,
      },
    };
  }

  private walletOf(playerId: string): Wallet {
    const wallet = this.wallets.get(playerId);
    if (wallet === undefined) throw new Error(`no wallet ${playerId}`);
    return wallet;
  }

  private player(playerId: string): Body {
    return { playerId, balance: this.balance(playerId) };
  }

  private balance(playerId: string): Body {
    const wallet = this.wallets.get(playerId) ?? { total: 0, held: 0 };
    return {
      playerId,
      currency: 'USD',
      total: money(wallet.total),
      held: money(wallet.held),
      available: money(wallet.total - wallet.held),
    };
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return text;
}

function send(response: ServerResponse, answer: Answer): void {
  response.writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers });
  response.end(JSON.stringify(answer.body));
}

function backoffice(path: string, request: IncomingMessage, faults: Faults): Answer {
  if (path.endsWith('/auth/login')) {
    const headers = { 'set-cookie': '__Host-bo_session=fake-session; HttpOnly; Secure' };
    return { status: 200, body: { username: 'operator', role: 'operator' }, headers };
  }
  if (request.headers.cookie !== '__Host-bo_session=fake-session')
    return error(401, 'UNAUTHORIZED');
  const mismatches = faults.mismatch === true ? 1 : 0;
  return {
    status: 200,
    body: {
      status: mismatches === 0 ? 'OK' : 'MISMATCH',
      walletsChecked: 3,
      mismatches,
      negativeBalances: 0,
      exposureBreaches: 0,
    },
  };
}

export async function startFakeApi(faults: Faults = {}): Promise<FakeApi> {
  const wallets = new FakeWallets(faults);
  const keysSeen = new Set<string>();
  let walletRequests = 0;
  let debits = 0;

  const route = async (request: IncomingMessage): Promise<Answer> => {
    const path = new URL(request.url ?? '/', 'http://fake').pathname;
    const text = await readBody(request);
    if (path.startsWith('/v1/backoffice/')) return backoffice(path, request, faults);
    const key = request.headers['x-provider-key'];
    if (typeof key === 'string') keysSeen.add(key);
    if (key !== FAKE_KEY) return error(401, 'UNAUTHORIZED');
    let body: Body = {};
    try {
      body = text === '' ? {} : (JSON.parse(text) as Body);
    } catch {
      return error(400, 'VALIDATION_FAILED');
    }
    if (path === '/v1/demo/players') return wallets.createPlayers(body['players'] as Body[]);
    const walletPath = /^\/v1\/demo\/players\/([^/]+)\/wallet$/.exec(path);
    if (walletPath !== null) return wallets.wallet(walletPath[1] ?? '');
    const operation = path.replace('/v1/wallet/', '');
    walletRequests += 1;
    if (faults.alwaysOverloaded === true) return error(503, 'OVERLOADED');
    if (faults.throttleEvery !== undefined && walletRequests % faults.throttleEvery === 0) {
      const status = walletRequests % (2 * faults.throttleEvery) === 0 ? 429 : 503;
      const code = status === 429 ? 'RATE_LIMITED' : 'OVERLOADED';
      return { ...error(status, code), headers: { 'retry-after': '1' } };
    }
    if (body['reserveId'] === undefined) return error(400, 'VALIDATION_FAILED');
    if (operation === 'debit' && faults.failDebitEvery !== undefined) {
      debits += 1;
      if (debits % faults.failDebitEvery === 0) return error(500, 'INTERNAL');
    }
    return wallets.operate(operation, body);
  };

  const server = createServer((request, response) => {
    route(request).then(
      (answer) => {
        send(response, answer);
      },
      (cause: unknown) => {
        send(response, { status: 500, body: { message: String(cause) } });
      },
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    keysSeen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
