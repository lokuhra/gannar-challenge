import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/backoffice/auth/password';

// T12: operator passwords are argon2id (conventions/05), stored as PHC strings.
describe('argon2id password hashing', () => {
  it('produces a PHC argon2id string with the OWASP minimum cost and a random salt', async () => {
    const first = await hashPassword('operator-demo');
    const second = await hashPassword('operator-demo');
    expect(first).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(first).not.toBe(second);
  });

  it('verifies the right password and refuses a wrong one', async () => {
    const hash = await hashPassword('operator-demo');
    expect(await verifyPassword(hash, 'operator-demo')).toBe(true);
    expect(await verifyPassword(hash, 'operator-demO')).toBe(false);
    expect(await verifyPassword(hash, '')).toBe(false);
  });

  it('verifies hashes made with other parameters (rotated env hashes)', async () => {
    const hash = await hashPassword('viewer-demo', { memoryKib: 8192, passes: 3, parallelism: 2 });
    expect(hash.startsWith('$argon2id$v=19$m=8192,t=3,p=2$')).toBe(true);
    expect(await verifyPassword(hash, 'viewer-demo')).toBe(true);
  });

  it('refuses malformed, non-argon2id or absurdly expensive hashes instead of throwing', async () => {
    const valid = await hashPassword('x');
    const salt = valid.split('$')[4] ?? '';
    const tag = valid.split('$')[5] ?? '';
    for (const hash of [
      'plain-password',
      '',
      valid.replace('$argon2id$', '$argon2i$'),
      valid.replace('v=19', 'v=16'),
      `$argon2id$v=19$m=4194304,t=2,p=1$${salt}$${tag}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${salt}`,
      `$argon2id$v=19$m=19456,t=2,p=1$***$${tag}`,
    ]) {
      expect(await verifyPassword(hash, 'x')).toBe(false);
    }
  });
});
