import { createHash, createHmac } from 'node:crypto';

/** Deterministic PRNG (mulberry32) seeded from SHA-256 of `matchId` and a stream name. */
export function rngFor(
  matchId: string,
  stream: string,
  secret: string | null = null,
): () => number {
  // With a secret the stream is an HMAC, so it cannot be recomputed from the public match id.
  const digest =
    secret === null
      ? createHash('sha256').update(`${stream}:${matchId}`, 'utf8').digest()
      : createHmac('sha256', secret).update(`${stream}:${matchId}`, 'utf8').digest();
  let state = digest.readUInt32LE(0);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
