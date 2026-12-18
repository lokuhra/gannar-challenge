import { randomBytes } from 'node:crypto';
import { PlayerIdSchema } from 'contracts';
import { sign, verify } from './signing';

/** HttpOnly cookie that binds this browser to one demo player (D913). `__Host-`: Secure, Path=/, no Domain. */
export const PLAYER_SESSION_COOKIE = '__Host-demo_player';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
/** Every visitor's player starts with the same simulated balance. */
export const DEMO_OPENING_BALANCE = '1000.00';
export const DEMO_CURRENCY = 'USD';
const PLAYER_ID_PREFIX = 'web-';

export function newPlayerId(): string {
  return `${PLAYER_ID_PREFIX}${randomBytes(12).toString('hex')}`;
}

/** Display name derived from the id, so it needs no storage. */
export function displayNameOf(playerId: string): string {
  return `Guest ${playerId.slice(PLAYER_ID_PREFIX.length, PLAYER_ID_PREFIX.length + 6)}`;
}

function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === PLAYER_SESSION_COOKIE) return rest.join('=');
  }
  return null;
}

/** The session's player id, or null when there is no cookie or its signature is not ours. */
export function readPlayerSession(request: Request, secret: string): string | null {
  const value = cookieValue(request);
  if (value === null) return null;
  const playerId = verify(secret, 'player', value);
  return playerId !== null && PlayerIdSchema.safeParse(playerId).success ? playerId : null;
}

export function playerSessionCookie(playerId: string, secret: string): string {
  return `${PLAYER_SESSION_COOKIE}=${sign(secret, 'player', playerId)}; Path=/; Max-Age=${String(SESSION_MAX_AGE_SECONDS)}; HttpOnly; Secure; SameSite=Strict`;
}

/** Expires the cookie in the browser: the next visit has no session and gets a new demo player. */
export function clearedPlayerSessionCookie(): string {
  return `${PLAYER_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}
