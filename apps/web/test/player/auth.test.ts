// @vitest-environment node
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';
import { parsePlayerJwtSecret } from '../../lib/env';
import { handleLogin, handleLogout, handleMe, type PlayerDeps } from '../../lib/player/handlers';
import {
  PLAYER_SESSION_COOKIE,
  clearedPlayerSessionCookie,
  issueSessionToken,
  playerSessionCookie,
  verifySessionToken,
} from '../../lib/player/session';

// T55 (D924): the player session is a HS256 JWT in a __Host- cookie; logout raises the token version.
const JWT_SECRET = 'j'.repeat(32);
const settings = { apiBaseUrl: 'http://api.test', providerApiKey: 'provider-key-123456' };
const key = (secret: string): Uint8Array => new TextEncoder().encode(secret);

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}
let sent: Sent[] = [];
let tokenVersion = 0;
let loginAnswer: Response | null = null;

const balance = {
  playerId: 'player1',
  currency: 'USD',
  total: '1000.00',
  held: '0.00',
  available: '1000.00',
};

const fakeApi: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const body =
    typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
  sent.push({ method: init?.method ?? 'GET', path: url.pathname, body });
  if (url.pathname === '/v1/demo/players/player1/wallet')
    return Promise.resolve(Response.json(balance));
  if (url.pathname === '/v1/demo/players/login') {
    return Promise.resolve(
      loginAnswer ??
        Response.json({ playerId: 'player1', displayName: 'Player 1', tokenVersion, balance }),
    );
  }
  if (url.pathname === '/v1/demo/players/player1/auth') {
    if (init?.method === 'DELETE') {
      tokenVersion += 1;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(Response.json({ tokenVersion }));
  }
  return Promise.resolve(
    Response.json({ code: 'NOT_FOUND', message: 'x', requestId: 'r' }, { status: 404 }),
  );
};

const deps: PlayerDeps = {
  settings,
  secret: 'k'.repeat(32),
  jwtSecret: JWT_SECRET,
  fetchImpl: fakeApi,
};

beforeEach(() => {
  sent = [];
  tokenVersion = 0;
  loginAnswer = null;
});

function cookieOf(token: string): string {
  return `${PLAYER_SESSION_COOKIE}=${token}`;
}
function req(method: 'GET' | 'POST', path: string, cookie?: string, body?: unknown): Request {
  const headers = new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' });
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request(`http://web.test${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

interface Variant {
  alg?: string;
  secret?: string;
  iss?: string;
  aud?: string;
  exp?: string | number;
  claims?: Record<string, unknown>;
  withExp?: boolean;
}

/** A token like ours with one thing changed, signed with the key it names. */
function signed(variant: Variant = {}): Promise<string> {
  const {
    alg = 'HS256',
    secret = JWT_SECRET,
    iss = 'gannar-player-bff',
    aud = 'gannar-player',
  } = variant;
  const jwt = new SignJWT(variant.claims ?? { ver: 0 })
    .setProtectedHeader({ alg })
    .setSubject('player1')
    .setJti('j')
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt();
  if (variant.withExp !== false) jwt.setExpirationTime(variant.exp ?? '8h');
  return jwt.sign(key(secret));
}

const accepts = async (token: string): Promise<boolean> =>
  (await verifySessionToken(token, JWT_SECRET)) !== null;

describe('the session token', () => {
  it('carries sub, jti, ver, issuer, audience and 8 h of life, signed HS256', async () => {
    const token = await issueSessionToken('player1', 3, JWT_SECRET);
    const decode = (part: string | undefined): Record<string, unknown> =>
      JSON.parse(Buffer.from(part ?? '', 'base64url').toString()) as Record<string, unknown>;
    const [header, payload] = token.split('.');
    expect(decode(header)).toMatchObject({ alg: 'HS256' });
    const claims = decode(payload);
    expect(claims).toMatchObject({
      sub: 'player1',
      ver: 3,
      iss: 'gannar-player-bff',
      aud: 'gannar-player',
    });
    expect(typeof claims['jti']).toBe('string');
    expect(Number(claims['exp']) - Number(claims['iat'])).toBe(8 * 60 * 60);
    expect(await verifySessionToken(token, JWT_SECRET)).toEqual({
      playerId: 'player1',
      version: 3,
    });
  });

  it('gives each token its own jti', async () => {
    const first = await issueSessionToken('player1', 0, JWT_SECRET);
    const second = await issueSessionToken('player1', 0, JWT_SECRET);
    expect(first).not.toBe(second);
  });

  it('accepts the reference token the refusals below are variations of', async () => {
    expect(await accepts(await signed())).toBe(true);
  });

  it('refuses another key, another algorithm, another issuer or audience, and an expired token', async () => {
    expect(await accepts(await signed({ secret: 'x'.repeat(32) }))).toBe(false);
    expect(await accepts(await signed({ alg: 'HS512' }))).toBe(false);
    expect(await accepts(await signed({ iss: 'someone' }))).toBe(false);
    expect(await accepts(await signed({ aud: 'other' }))).toBe(false);
    expect(await accepts(await signed({ exp: Math.floor(Date.now() / 1000) - 10 }))).toBe(false);
  });

  it('refuses alg none, garbage, a token without exp, and a missing or non-integer version', async () => {
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"player1","ver":0}').toString('base64url')}.`;
    expect(await accepts(unsigned)).toBe(false);
    expect(await accepts('not-a-jwt')).toBe(false);
    expect(await accepts(await signed({ withExp: false }))).toBe(false);
    expect(await accepts(await signed({ claims: {} }))).toBe(false);
    expect(await accepts(await signed({ claims: { ver: 1.5 } }))).toBe(false);
    expect(await accepts(await signed({ claims: { ver: -1 } }))).toBe(false);
  });
});

describe('the session cookie and its key', () => {
  it('travels in a __Host- HttpOnly Secure SameSite=Lax cookie that lasts 8 h', () => {
    const cookie = playerSessionCookie('abc.def.ghi');
    expect(PLAYER_SESSION_COOKIE.startsWith('__Host-')).toBe(true);
    expect(cookie.startsWith(`${PLAYER_SESSION_COOKIE}=abc.def.ghi;`)).toBe(true);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=28800'])
      expect(cookie).toContain(`; ${part}`);
    expect(cookie).not.toMatch(/Domain=/i);
    expect(clearedPlayerSessionCookie()).toMatch(/Max-Age=0.*HttpOnly.*Secure.*SameSite=Lax/);
  });

  it('needs its own secret: required in production, 32+ characters', () => {
    expect(() => parsePlayerJwtSecret({ NODE_ENV: 'production' })).toThrow();
    expect(() => parsePlayerJwtSecret({ PLAYER_JWT_SECRET: 'short' })).toThrow();
    expect(parsePlayerJwtSecret({ NODE_ENV: 'production', PLAYER_JWT_SECRET: JWT_SECRET })).toBe(
      JWT_SECRET,
    );
    expect(parsePlayerJwtSecret({ NODE_ENV: 'test' }).length).toBeGreaterThanOrEqual(32);
  });
});

describe('POST /api/player/login', () => {
  it('sets the session cookie with the version the API answered and returns the username and balance', async () => {
    tokenVersion = 2;
    const response = await handleLogin(
      req('POST', '/api/player/login', undefined, { username: 'player1', password: 'player-demo' }),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ username: 'player1', balance });
    const set = response.headers.get('set-cookie') ?? '';
    const token = set.slice(PLAYER_SESSION_COOKIE.length + 1, set.indexOf(';'));
    expect(await verifySessionToken(token, JWT_SECRET)).toEqual({
      playerId: 'player1',
      version: 2,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(sent[0]).toMatchObject({
      path: '/v1/demo/players/login',
      body: { username: 'player1', password: 'player-demo', client: '203.0.113.9' },
    });
  });

  it('answers 401 without a cookie for a wrong password and relays the rate limit with Retry-After', async () => {
    loginAnswer = Response.json(
      { code: 'UNAUTHORIZED', message: 'Invalid username or password', requestId: 'r' },
      { status: 401 },
    );
    const wrong = await handleLogin(
      req('POST', '/api/player/login', undefined, { username: 'player1', password: 'x' }),
      deps,
    );
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    loginAnswer = Response.json(
      { code: 'RATE_LIMITED', message: 'Too many login attempts', requestId: 'r' },
      { status: 429, headers: { 'retry-after': '42' } },
    );
    const limited = await handleLogin(
      req('POST', '/api/player/login', undefined, { username: 'player1', password: 'x' }),
      deps,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('42');
  });

  it('refuses a malformed body and fields it does not know, before calling the API', async () => {
    for (const body of [
      {},
      { username: 'player1' },
      { username: 'player1', password: 'x', client: 'spoofed' },
      { username: 5, password: 'x' },
    ]) {
      expect(
        (await handleLogin(req('POST', '/api/player/login', undefined, body), deps)).status,
      ).toBe(400);
    }
    expect(sent).toEqual([]);
  });
});

describe('GET /api/player/me', () => {
  it('answers the username and balance of a session at the current version', async () => {
    const token = await issueSessionToken('player1', 0, JWT_SECRET);
    const response = await handleMe(req('GET', '/api/player/me', cookieOf(token)), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ username: 'player1', balance });
  });

  it('is 401 with no cookie, a forged one, and a token whose version logout has passed', async () => {
    expect((await handleMe(req('GET', '/api/player/me'), deps)).status).toBe(401);
    expect((await handleMe(req('GET', '/api/player/me', cookieOf('forged')), deps)).status).toBe(
      401,
    );
    const old = await issueSessionToken('player1', 0, JWT_SECRET);
    tokenVersion = 1;
    expect((await handleMe(req('GET', '/api/player/me', cookieOf(old)), deps)).status).toBe(401);
  });

  it('is 401 for a token of a player the API no longer knows', async () => {
    const token = await issueSessionToken('ghost', 0, JWT_SECRET);
    expect((await handleMe(req('GET', '/api/player/me', cookieOf(token)), deps)).status).toBe(401);
  });
});

describe('POST /api/player/logout', () => {
  it('raises the token version, clears the cookie, and kills the old token', async () => {
    const token = await issueSessionToken('player1', 0, JWT_SECRET);
    const response = await handleLogout(
      req('POST', '/api/player/logout', cookieOf(token), {}),
      deps,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toBe(clearedPlayerSessionCookie());
    expect(
      sent.some(
        (call) => call.method === 'DELETE' && call.path === '/v1/demo/players/player1/auth',
      ),
    ).toBe(true);
    expect((await handleMe(req('GET', '/api/player/me', cookieOf(token)), deps)).status).toBe(401);
  });

  it('without a session, or with an already revoked token, only clears the cookie and revokes nobody', async () => {
    const stale = await issueSessionToken('player1', 0, JWT_SECRET);
    tokenVersion = 1;
    for (const cookie of [undefined, cookieOf(stale), cookieOf('forged')]) {
      const response = await handleLogout(req('POST', '/api/player/logout', cookie, {}), deps);
      expect(response.status).toBe(204);
      expect(response.headers.get('set-cookie')).toBe(clearedPlayerSessionCookie());
    }
    expect(tokenVersion).toBe(1);
  });
});
