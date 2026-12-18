import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * HMAC-SHA256 signatures for values the browser holds but must not change (D913). The purpose is part of
 * the signed text, so a player cookie can never be replayed as a bet ticket or the other way round.
 */
export type SignPurpose = 'player' | 'ticket';

function mac(secret: string, purpose: SignPurpose, data: string): string {
  return createHmac('sha256', secret).update(`${purpose}:${data}`).digest('base64url');
}

/** `data.signature`; `data` must not contain a dot (callers pass ids or base64url). */
export function sign(secret: string, purpose: SignPurpose, data: string): string {
  return `${data}.${mac(secret, purpose, data)}`;
}

/** Returns the data when the signature is valid (constant-time compare), otherwise null. */
export function verify(secret: string, purpose: SignPurpose, signed: string): string | null {
  const dot = signed.lastIndexOf('.');
  if (dot <= 0) return null;
  const data = signed.slice(0, dot);
  const given = Buffer.from(signed.slice(dot + 1));
  const expected = Buffer.from(mac(secret, purpose, data));
  return given.length === expected.length && timingSafeEqual(given, expected) ? data : null;
}
