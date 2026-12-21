// Client components import the formatting helpers from `i18n`. The three catalogues must not travel to
// the browser with them (the server sends the active one to next-intl), so they live in their own module
// and the package declares no side effects, which lets the bundler drop it (T179).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');

describe('client weight of the i18n entry', () => {
  it('keeps the catalogues out of the module with the helpers', () => {
    expect(read('../src/index.ts')).not.toContain('.json');
  });

  it('declares no side effects, so unused catalogues are dropped', () => {
    expect(JSON.parse(read('../package.json'))).toMatchObject({ sideEffects: false });
  });
});
