// T121: an e2e run must leave the committed screenshots of earlier tasks as they are.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screensDir } from '../e2e/screens';

const E2E = path.resolve(import.meta.dirname, '../e2e');
const REPO = path.resolve(E2E, '../../..');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('where the e2e specs save their screenshots', () => {
  it('writes to the gitignored results folder by default', () => {
    vi.stubEnv('E2E_SAVE_SCREENS', '');
    expect(screensDir('T106-screens')).toBe(path.join(E2E, '.results/screens/T106-screens'));
    expect(readFileSync(path.join(REPO, '.gitignore'), 'utf8')).toContain('apps/web/e2e/.results/');
  });

  it('writes next to the test evidence only when asked', () => {
    vi.stubEnv('E2E_SAVE_SCREENS', '1');
    expect(screensDir('T121-screens')).toBe(path.join(REPO, 'docs/test-evidence/T121-screens'));
  });

  it('is what every spec uses: none names the evidence folder itself', () => {
    const specs = readdirSync(E2E).filter((file) => file.endsWith('.spec.ts'));
    const hardcoded = specs.filter((file) =>
      /'[^'\n]*docs\/test-evidence\//.test(readFileSync(path.join(E2E, file), 'utf8')),
    );
    expect(hardcoded).toEqual([]);
  });
});
