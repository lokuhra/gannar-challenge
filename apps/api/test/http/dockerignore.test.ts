import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// S8 (security review): env files and secrets in any folder must stay out of the build context.
const lines = readFileSync(resolve(__dirname, '../../../../.dockerignore'), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim());

describe('.dockerignore', () => {
  it.each(['**/.env', '**/.env.*', '**/secrets'])('excludes %s at any depth', (pattern) => {
    expect(lines).toContain(pattern);
  });

  it('keeps the example env files in the context', () => {
    expect(lines).toContain('!**/.env.example');
  });
});
