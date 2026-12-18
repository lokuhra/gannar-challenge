import { randomUUID } from 'node:crypto';
import { PlayerIdSchema } from 'contracts';
import { jwtVerify, SignJWT } from 'jose';

/**
 * Player session (T55, D924): an HS256 JWT in an HttpOnly cookie. `__Host-`: Secure, Path=/, no Domain.
 * Lax (not Strict) so a link from another site keeps the player signed in; writes still refuse
 * cross-site requests (same-origin.ts).
 */
export const PLAYER_SESSION_COOKIE = '__Host-player_session';
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const ISSUER = 'gannar-player-bff';
const AUDIENCE = 'gannar-player';
const ALGORITHM = 'HS256';

/** The simulated currency every demo account is paid in. */
export const DEMO_CURRENCY = 'USD';

export interface SessionClaims {
  playerId: string;
  /** The `players.token_version` the token was issued with; logout raises the stored one. */
  version: number;
  /** The token id: what a single-session logout revokes. */
  tokenId: string;
  /** When the token expires, as an ISO time: a revocation is kept until then. */
  expiresAt: string;
}

const keyOf = (secret: string): Uint8Array => new TextEncoder().encode(secret);

export function issueSessionToken(
  playerId: string,
  version: number,
  secret: string,
): Promise<string> {
  return new SignJWT({ ver: version })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(playerId)
    .setJti(randomUUID())
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${String(SESSION_TTL_SECONDS)}s`)
    .sign(keyOf(secret));
}

/** The claims of a valid token (algorithm pinned, issuer, audience, expiry and claims checked), else null. */
export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, keyOf(secret), {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['sub', 'jti', 'exp', 'ver'],
    });
    const version = payload['ver'];
    const playerId = PlayerIdSchema.safeParse(payload.sub);
    if (
      !playerId.success ||
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 0
    ) {
      return null;
    }
    const tokenId = payload.jti;
    if (typeof tokenId !== 'string' || typeof payload.exp !== 'number') return null;
    return {
      playerId: playerId.data,
      version,
      tokenId,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
    };
  } catch {
    return null;
  }
}

function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === PLAYER_SESSION_COOKIE) return rest.join('=');
  }
  return null;
}

/** The token's claims when the request carries a validly signed, unexpired session token. Not yet checked against logout. */
export async function readSessionClaims(
  request: Request,
  secret: string,
): Promise<SessionClaims | null> {
  const value = cookieValue(request);
  return value === null ? null : verifySessionToken(value, secret);
}

export function playerSessionCookie(token: string): string {
  return `${PLAYER_SESSION_COOKIE}=${token}; Path=/; Max-Age=${String(SESSION_TTL_SECONDS)}; HttpOnly; Secure; SameSite=Lax`;
}

/** Expires the cookie in the browser. */
export function clearedPlayerSessionCookie(): string {
  return `${PLAYER_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
