// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCsp } from '../lib/csp';

const APP = join(import.meta.dirname, '..', 'app');
const PNG_SIGNATURE = '89504e470d0a1a0a';

describe('site icons (T41b)', () => {
  it('has an SVG icon, a 16/32/48 favicon.ico and a 180px apple icon', () => {
    expect(readFileSync(join(APP, 'icon.svg'), 'utf8')).toContain('<svg');
    const ico = readFileSync(join(APP, 'favicon.ico'));
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]);
    expect([0, 1, 2].map((index) => ico[6 + 16 * index])).toEqual([16, 32, 48]);
    const apple = readFileSync(join(APP, 'apple-icon.png'));
    expect(apple.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE);
    expect([apple.readUInt32BE(16), apple.readUInt32BE(20)]).toEqual([180, 180]);
  });

  it('the CSP lets the page load its own icons', () => {
    const csp = buildCsp('nonce', false);
    expect(csp).toMatch(/img-src [^;]*'self'/);
  });

  it('sets the dark theme colour in the root layout', () => {
    expect(readFileSync(join(APP, 'layout.tsx'), 'utf8')).toContain("themeColor: '#0f1329'");
  });
});
