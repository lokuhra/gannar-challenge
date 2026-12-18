import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/** argon2id cost parameters (memory in KiB, iterations, lanes). */
export interface Argon2Cost {
  readonly memoryKib: number;
  readonly passes: number;
  readonly parallelism: number;
}

/** OWASP Password Storage Cheat Sheet minimum for argon2id: 19 MiB, 2 iterations, 1 lane. */
export const DEFAULT_COST: Argon2Cost = { memoryKib: 19_456, passes: 2, parallelism: 1 };

const ARGON2_VERSION = 19;
const SALT_BYTES = 16;
const TAG_BYTES = 32;
/** Upper bounds for a stored hash: a hash from the database must never become a memory or CPU bomb. */
const MAX_MEMORY_KIB = 262_144;
const MAX_PASSES = 10;
const MAX_PARALLELISM = 8;
const MIN_SALT_BYTES = 8;
const MIN_TAG_BYTES = 16;
const MAX_TAG_BYTES = 64;

/** PHC string: `$argon2id$v=19$m=<KiB>,t=<passes>,p=<lanes>$<salt b64>$<tag b64>` (unpadded base64). */
const PHC_PATTERN =
  /^\$argon2id\$v=(\d+)\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,3})\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface ParsedHash {
  readonly cost: Argon2Cost;
  readonly salt: Buffer;
  readonly tag: Buffer;
}

function derive(
  password: string,
  salt: Buffer,
  cost: Argon2Cost,
  tagBytes: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(password, 'utf8'),
        nonce: salt,
        parallelism: cost.parallelism,
        tagLength: tagBytes,
        memory: cost.memoryKib,
        passes: cost.passes,
      },
      (error, tag) => {
        if (error) reject(error);
        else resolve(tag);
      },
    );
  });
}

const toBase64 = (bytes: Buffer): string => bytes.toString('base64').replace(/=+$/, '');

function isWithinBounds(cost: Argon2Cost): boolean {
  return (
    cost.parallelism >= 1 &&
    cost.parallelism <= MAX_PARALLELISM &&
    cost.passes >= 1 &&
    cost.passes <= MAX_PASSES &&
    cost.memoryKib >= 8 * cost.parallelism &&
    cost.memoryKib <= MAX_MEMORY_KIB
  );
}

function parseHash(hash: string): ParsedHash | undefined {
  const match = PHC_PATTERN.exec(hash);
  if (!match) return undefined;
  const [, version, memory, passes, lanes, salt, tag] = match;
  if (Number(version) !== ARGON2_VERSION || !salt || !tag) return undefined;
  const cost = { memoryKib: Number(memory), passes: Number(passes), parallelism: Number(lanes) };
  const saltBytes = Buffer.from(salt, 'base64');
  const tagBytes = Buffer.from(tag, 'base64');
  if (!isWithinBounds(cost) || saltBytes.length < MIN_SALT_BYTES) return undefined;
  if (tagBytes.length < MIN_TAG_BYTES || tagBytes.length > MAX_TAG_BYTES) return undefined;
  return { cost, salt: saltBytes, tag: tagBytes };
}

/** Hashes a password with argon2id and a random salt, as a PHC string (conventions/05). */
export async function hashPassword(
  password: string,
  cost: Argon2Cost = DEFAULT_COST,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const tag = await derive(password, salt, cost, TAG_BYTES);
  const parameters = `m=${String(cost.memoryKib)},t=${String(cost.passes)},p=${String(cost.parallelism)}`;
  return `$argon2id$v=${String(ARGON2_VERSION)}$${parameters}$${toBase64(salt)}$${toBase64(tag)}`;
}

/**
 * True when `password` matches the PHC `hash`. Malformed, non-argon2id or out-of-bounds hashes are
 * a plain `false`, never an exception; the tags are compared in constant time. Runs on the libuv
 * thread pool, so a login never blocks the event loop.
 */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  const parsed = parseHash(hash);
  if (!parsed) return false;
  const tag = await derive(password, parsed.salt, parsed.cost, parsed.tag.length);
  return timingSafeEqual(tag, parsed.tag);
}
