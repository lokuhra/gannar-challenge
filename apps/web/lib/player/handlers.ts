import { randomUUID } from 'node:crypto';
import {
  BalanceSchema,
  DemoBetSchema,
  DemoMatchListSchema,
  DemoMatchResultsSchema,
  DemoMatchSchema,
  ErrorSchema,
  EventIdSchema,
  classifyDemoEvent,
  OperationResponseSchema,
  PlayerAuthStateSchema,
  PlayerSessionSchema,
  PlayerTopupResultSchema,
  ReserveResponseSchema,
  type Balance,
  type DemoMatch,
  type DemoMatchResults,
  type Selection,
} from 'contracts';
import { z } from 'zod';
import {
  PlaceBetRequestSchema,
  SettleMatchRequestSchema,
  type PlaceBetPick,
  type PlaceBetResponse,
  type SettleMatchResponse,
} from '../../features/betting/bff-schemas';
import { potentialPayout } from '../../features/betting/slip-math';
import { ApiError, createApiClient, type ApiClient } from '../api-client';
import type { ServerSettings } from '../env';
import { errorResponse } from '../error-response';
import { betOutcome } from './bet-outcome';
import { tooManyRequests } from './limits';
import { clientAddress } from './rate-limit';
import {
  clearedPlayerSessionCookie,
  DEMO_CURRENCY,
  issueSessionToken,
  playerSessionCookie,
  readSessionClaims,
  type SessionClaims,
} from './session';
import { issueTicket, readTicket, type Ticket } from './ticket';

/**
 * Player BFF (T40b H1, D913; login T55, D924). The browser never names a player, a result or a payout: the
 * player comes from the session JWT, the odds from the match (the browser's are only compared, T68), the
 * result from the match results.
 */
export interface PlayerDeps {
  settings: ServerSettings;
  /** Signs the bet tickets. */
  secret: string;
  /** Signs the player session JWT. */
  jwtSecret: string;
  fetchImpl?: typeof fetch;
  /** Seconds before this caller may try one more login (0 = now). */
  loginWait?: (request: Request) => number;
}

const PROVIDER = { auth: { kind: 'provider' } } as const;

function clientOf(deps: PlayerDeps): ApiClient {
  return createApiClient(deps.settings, deps.fetchImpl);
}

/** Relays a contract error of the API; anything else (unreachable, odd answer) is a bad gateway. */
function fromUpstream(error: unknown): Response {
  if (error instanceof ApiError) {
    const parsed = ErrorSchema.safeParse(error.body);
    if (parsed.success) {
      const headers = error.retryAfter === null ? undefined : { 'retry-after': error.retryAfter };
      return Response.json(parsed.data, { status: error.status, ...(headers ? { headers } : {}) });
    }
  }
  return errorResponse(502, 'INTERNAL', 'unexpected answer from the API');
}

/**
 * The browser may only name matches of the seeded catalogue (LM-01..LM-24): an invented id would
 * each get its own event liability cap (T47a M4) and its own pricing work (H2).
 */
const isCatalogueMatch = (matchId: string): boolean => classifyDemoEvent(matchId) === 'catalogue';

const noSession = (): Response => errorResponse(401, 'UNAUTHORIZED', 'no player session');
const invalid = (message: string): Response => errorResponse(400, 'VALIDATION_FAILED', message);

async function readBody(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

/**
 * The session's player: the token must be ours and unexpired and carry a version no lower than the stored one,
 * so a token dies at logout instead of at expiry (D924). Null when there is no valid session; an unreachable
 * API throws, so the caller answers 502 and not a false "logged out".
 */
async function authenticate(request: Request, deps: PlayerDeps): Promise<string | null> {
  return (await sessionOf(request, deps))?.playerId ?? null;
}

/** Like `authenticate`, with the claims, for the callers that need the token id (logout). */
async function sessionOf(request: Request, deps: PlayerDeps): Promise<SessionClaims | null> {
  const claims = await readSessionClaims(request, deps.jwtSecret);
  if (claims === null) return null;
  try {
    const state = await clientOf(deps).get(
      `/v1/demo/players/${claims.playerId}/auth?jti=${encodeURIComponent(claims.tokenId)}`,
      PlayerAuthStateSchema,
      PROVIDER,
    );
    return claims.version >= state.tokenVersion && !state.isRevoked ? claims : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/**
 * The viewer of a public page (odds, match list): the player of a live session. A revoked, expired or forged
 * token is anonymous, and so is any failure of the check: a public page must not break because of it (T55a L1).
 * Never used for money.
 */
async function viewerOf(request: Request, deps: PlayerDeps): Promise<string | null> {
  try {
    return await authenticate(request, deps);
  } catch {
    return null;
  }
}

const LoginBodySchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});
const CLIENT_MAX = 64;

/** `POST /api/player/login`: the API checks the demo account; the BFF issues the session cookie (T55). */
export async function handleLogin(request: Request, deps: PlayerDeps): Promise<Response> {
  const parsed = LoginBodySchema.safeParse(await readBody(request));
  if (!parsed.success) return invalid('login needs a username and a password');
  const wait = deps.loginWait?.(request) ?? 0;
  if (wait > 0) return tooManyRequests(wait);
  try {
    const session = await clientOf(deps).post('/v1/demo/players/login', PlayerSessionSchema, {
      ...PROVIDER,
      body: { ...parsed.data, client: clientAddress(request).slice(0, CLIENT_MAX) },
    });
    const token = await issueSessionToken(session.playerId, session.tokenVersion, deps.jwtSecret);
    const headers = new Headers({ 'cache-control': 'no-store' });
    headers.set('set-cookie', playerSessionCookie(token));
    return Response.json({ username: session.playerId, balance: session.balance }, { headers });
  } catch (error) {
    return fromUpstream(error);
  }
}

/** `GET /api/player/me`: the signed-in player and balance, or 401. */
export async function handleMe(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const playerId = await authenticate(request, deps);
    if (playerId === null) return noSession();
    const balance = await clientOf(deps).get(
      `/v1/demo/players/${playerId}/wallet`,
      BalanceSchema,
      PROVIDER,
    );
    return Response.json(
      { username: playerId, balance },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    return fromUpstream(error);
  }
}

const loggedOut = (): Response =>
  new Response(null, {
    status: 204,
    headers: { 'set-cookie': clearedPlayerSessionCookie(), 'cache-control': 'no-store' },
  });

/**
 * `POST /api/player/logout`: revokes only this session's token id (until it would have expired) and clears the
 * cookie; the account's other sessions keep working (T55a). A request without a valid current session revokes
 * nobody. If the API cannot be reached the cookie is kept, so the player can retry.
 */
export async function handleLogout(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const session = await sessionOf(request, deps);
    if (session !== null) {
      await clientOf(deps).put(
        `/v1/demo/players/${session.playerId}/revoked-tokens/${encodeURIComponent(session.tokenId)}`,
        { ...PROVIDER, body: { expiresAt: session.expiresAt } },
      );
    }
    return loggedOut();
  } catch (error) {
    return fromUpstream(error);
  }
}

/** `POST /api/player/logout-all`: raises the account's token version, so every session of the account ends. */
export async function handleLogoutAll(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const playerId = await authenticate(request, deps);
    if (playerId !== null) {
      await clientOf(deps).delete(`/v1/demo/players/${playerId}/auth`, PROVIDER);
    }
    return loggedOut();
  } catch (error) {
    return fromUpstream(error);
  }
}

/**
 * `POST /api/player/topup`: "Reset demo balance". The API puts the session player's wallet back to 1,000.00 when
 * its balance plus the stake of its open bets is under 500.00 (audited ledger entry, once a minute). Each click is its own key, so a double
 * click is two harmless asks; a retry of the same request is not a thing the browser does.
 */
export async function handleTopup(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const playerId = await authenticate(request, deps);
    if (playerId === null) return noSession();
    const result = await clientOf(deps).post(
      `/v1/demo/players/${playerId}/topup`,
      PlayerTopupResultSchema,
      { ...PROVIDER, body: { key: randomUUID() } },
    );
    return Response.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return fromUpstream(error);
  }
}

/** `GET /api/demo/wallet`: the balance of the session's player, never of another one. */
export async function handleWallet(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const playerId = await authenticate(request, deps);
    if (playerId === null) return noSession();
    const balance = await clientOf(deps).get(
      `/v1/demo/players/${playerId}/wallet`,
      BalanceSchema,
      PROVIDER,
    );
    return Response.json(balance);
  } catch (error) {
    return fromUpstream(error);
  }
}

const DEFAULT_BETS = 5;
const MAX_BETS = 20;

function betLimit(request: Request): number {
  const raw = Number(new URL(request.url).searchParams.get('limit'));
  if (!Number.isInteger(raw) || raw < 1) return DEFAULT_BETS;
  return Math.min(raw, MAX_BETS);
}

/** `GET /api/demo/bets`: the latest bets of the session's player only (T41b, D913). */
export async function handleBets(request: Request, deps: PlayerDeps): Promise<Response> {
  try {
    const playerId = await authenticate(request, deps);
    if (playerId === null) return noSession();
    const bets = await clientOf(deps).get(
      `/v1/demo/players/${playerId}/bets?limit=${String(betLimit(request))}`,
      z.array(DemoBetSchema),
      PROVIDER,
    );
    return Response.json(bets, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return fromUpstream(error);
  }
}

/**
 * `GET /api/demo/match`: a new match, or the one named by `?matchId=` (public data derived from the id; the
 * event page needs it to reload the same match, T48). The id is validated before it reaches the API.
 */
export async function handleMatch(request: Request, deps: PlayerDeps): Promise<Response> {
  const requested = new URL(request.url).searchParams.get('matchId');
  if (
    requested !== null &&
    (!EventIdSchema.safeParse(requested).success || !isCatalogueMatch(requested))
  ) {
    return invalid('matchId is not a match of the catalogue');
  }
  const path = viewPath(
    '/v1/demo/match',
    requested === null ? [] : [['matchId', requested]],
    await viewerOf(request, deps),
  );
  try {
    return Response.json(await clientOf(deps).get(path, DemoMatchSchema, PROVIDER));
  } catch (error) {
    return fromUpstream(error);
  }
}

/**
 * The API path of a view of a match: a live match is drawn from the timeline of the viewing player
 * (T47b), so the session player, when there is one, goes with the request.
 */
function viewPath(
  base: string,
  params: readonly (readonly [string, string])[],
  playerId: string | null,
): string {
  const query = [...params, ...(playerId === null ? [] : [['playerId', playerId] as const])]
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return query === '' ? base : `${base}?${query}`;
}

/** `GET /api/demo/matches`: the seeded catalogue, listed without a session, as the visitor's own view when there is one (T47). */
export async function handleMatches(request: Request, deps: PlayerDeps): Promise<Response> {
  const path = viewPath('/v1/demo/matches', [], await viewerOf(request, deps));
  try {
    return Response.json(await clientOf(deps).get(path, DemoMatchListSchema, PROVIDER));
  } catch (error) {
    return fromUpstream(error);
  }
}

/**
 * The contract selection of a pick as the match offers it now, or why it cannot be bet: the match no longer
 * offers it, or its price is not the one the player saw (T68).
 */
function resolvePick(
  match: DemoMatch,
  pick: PlaceBetPick,
): Selection | 'MARKET_SUSPENDED' | 'ODDS_CHANGED' {
  const market = match.markets.find((item) => item.market === pick.market);
  const choice = market?.selections.find((item) => item.selectionId === pick.selectionId);
  if (!market || !choice) return 'MARKET_SUSPENDED';
  if (choice.odds !== pick.odds) return 'ODDS_CHANGED';
  return {
    eventId: match.matchId,
    market: market.market,
    odds: choice.odds,
    isLive: market.isLive,
    selectionId: choice.selectionId,
  };
}

/** A refusal of the BFF itself: nothing was reserved, so the balance is the wallet's as it stands. */
async function refused(
  client: ApiClient,
  playerId: string,
  reason: 'MARKET_SUSPENDED' | 'ODDS_CHANGED',
): Promise<Response> {
  const balance = await client.get(`/v1/demo/players/${playerId}/wallet`, BalanceSchema, PROVIDER);
  const answer: PlaceBetResponse = { decision: 'REJECTED', reasonCodes: [reason], balance };
  return Response.json(answer);
}

interface BetPlan {
  ticket: Ticket;
  selections: Selection[];
}

/**
 * Validates the slip and prices it from the API's match: the odds the browser names are only compared with
 * the offer, never sent on, so a bet is placed at the price the player saw or not at all (T68).
 */
async function planBet(
  client: ApiClient,
  playerId: string,
  body: unknown,
): Promise<BetPlan | Response> {
  const parsed = PlaceBetRequestSchema.safeParse(body);
  if (!parsed.success) return invalid('the bet must name a match, a stake and up to 3 picks');
  const { matchId, stake, picks } = parsed.data;
  if (!isCatalogueMatch(matchId)) return invalid('matchId is not a match of the catalogue');
  // One selection per bet: two markets of one match are correlated and cannot be multiplied (C2).
  const [pick] = picks;
  if (picks.length !== 1 || !pick) return invalid('a bet takes one selection of one match');
  const match = await client.get(
    viewPath('/v1/demo/match', [['matchId', matchId]], playerId),
    DemoMatchSchema,
    PROVIDER,
  );
  const selection = resolvePick(match, pick);
  if (typeof selection === 'string') return refused(client, playerId, selection);
  const selections = [selection];
  const payout = potentialPayout(stake, [selection.odds]);
  if (payout === null) return invalid('stake or payout out of range');
  const reserveId = `W-${randomUUID()}`;
  const ticket: Ticket = {
    reserveId,
    playerId,
    matchId,
    stake,
    potentialPayout: payout,
    picks: [{ market: pick.market, selectionId: pick.selectionId }],
  };
  return { ticket, selections };
}

/** `POST /api/wallet/bet`: reserve, and only when ACCEPTED debit the same reserve (spec 003). */
export async function handleBet(request: Request, deps: PlayerDeps): Promise<Response> {
  const client = clientOf(deps);
  try {
    const playerId = await authenticate(request, deps);
    if (playerId === null) return noSession();
    const plan = await planBet(client, playerId, await readBody(request));
    if (plan instanceof Response) return plan;
    const { ticket, selections } = plan;
    const decision = await client.post('/v1/wallet/reserve', ReserveResponseSchema, {
      ...PROVIDER,
      body: {
        reserveId: ticket.reserveId,
        playerId,
        currency: DEMO_CURRENCY,
        stake: ticket.stake,
        potentialPayout: ticket.potentialPayout,
        selections,
      },
    });
    if (decision.decision === 'REJECTED') {
      const rejected: PlaceBetResponse = {
        decision: 'REJECTED',
        reasonCodes: decision.reasonCodes,
        balance: decision.balance,
      };
      return Response.json(rejected);
    }
    const debit = await client.post('/v1/wallet/debit', OperationResponseSchema, {
      ...PROVIDER,
      body: { reserveId: ticket.reserveId, playerId, amount: ticket.stake },
    });
    const accepted: PlaceBetResponse = {
      decision: 'ACCEPTED',
      reserveId: ticket.reserveId,
      potentialPayout: ticket.potentialPayout,
      balance: debit.balance,
      ticket: issueTicket(ticket, deps.secret),
    };
    return Response.json(accepted);
  } catch (error) {
    return fromUpstream(error);
  }
}

interface Scope {
  playerId: string;
  matchId: string;
}

/** Every ticket must be ours (signature), of this session's player and of this match; else null. */
function ownTickets(signed: readonly string[], secret: string, scope: Scope): Ticket[] | null {
  const tickets: Ticket[] = [];
  for (const value of signed) {
    const ticket = readTicket(value, secret);
    if (ticket?.playerId !== scope.playerId || ticket.matchId !== scope.matchId) return null;
    tickets.push(ticket);
  }
  return tickets;
}

/**
 * `POST /api/wallet/settle`: finishes the match and settles the session's bets on it. Result and payout
 * come from the match results and the signed ticket (D913); a retry replays (same payload, spec 003).
 */
export async function handleSettle(request: Request, deps: PlayerDeps): Promise<Response> {
  let playerId: string | null;
  try {
    playerId = await authenticate(request, deps);
  } catch (error) {
    return fromUpstream(error);
  }
  if (playerId === null) return noSession();
  const parsed = SettleMatchRequestSchema.safeParse(await readBody(request));
  if (!parsed.success) return invalid('settle needs a match id and the tickets of its bets');
  const { matchId } = parsed.data;
  const tickets = ownTickets(parsed.data.tickets, deps.secret, { playerId, matchId });
  if (tickets === null) return errorResponse(403, 'FORBIDDEN', 'a ticket is not yours');
  const client = clientOf(deps);
  try {
    // The API draws the outcome of each bet from the player's timeline of the instance stored with
    // the bet (D137): the BFF names the bet, never a time, and gets back only its own selection.
    const fetched = await Promise.all(
      tickets.map((ticket) =>
        client.post(
          `/v1/demo/matches/${encodeURIComponent(matchId)}/results`,
          DemoMatchResultsSchema,
          { ...PROVIDER, body: { playerId, reserveId: ticket.reserveId } },
        ),
      ),
    );
    const own: DemoMatchResults['outcomes'] = [];
    const settled: SettleMatchResponse['settled'] = [];
    let balance: Balance | undefined;
    for (const [index, ticket] of tickets.entries()) {
      const results = fetched[index];
      if (!results) return errorResponse(502, 'INTERNAL', 'unexpected answer from the API');
      const outcome = betOutcome(ticket.picks, ticket.potentialPayout, results);
      // The player learns only the outcomes of what they bet on, never the rest of the match (C1).
      own.push(
        ...results.outcomes.filter((item) =>
          ticket.picks.some(
            (pick) => pick.market === item.market && pick.selectionId === item.selectionId,
          ),
        ),
      );
      // Sequential on purpose (D915): settlements keep ticket order and stop at the first failure, so a
      // retry replays the same prefix (spec 003); parallel calls would break that and the wallet order.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      const operation = await client.post('/v1/wallet/settle', OperationResponseSchema, {
        ...PROVIDER,
        body: { reserveId: ticket.reserveId, playerId, ...outcome },
      });
      settled.push({ reserveId: ticket.reserveId, ...outcome });
      balance = operation.balance;
    }
    if (!balance) return invalid('no bet to settle');
    const response: SettleMatchResponse = { results: { matchId, outcomes: own }, settled, balance };
    return Response.json(response);
  } catch (error) {
    return fromUpstream(error);
  }
}
