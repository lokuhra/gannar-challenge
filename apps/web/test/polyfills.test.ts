import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../next.config';

const original = URL.canParse.bind(URL);

afterEach(() => {
  URL.canParse = original;
  vi.resetModules();
});

describe('client polyfills (T182)', () => {
  it("replaces Next's polyfill module with the app's own", () => {
    expect(nextConfig.turbopack?.resolveAlias?.['../build/polyfills/polyfill-module']).toBe(
      './lib/polyfills.ts',
    );
  });

  it('keeps URL.canParse, which browsers Next supports may lack', async () => {
    // Shadowed, not deleted: the test environment inherits it from a parent class
    Object.defineProperty(URL, 'canParse', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await import('../lib/polyfills');
    expect(URL.canParse('https://example.com/a')).toBe(true);
    expect(URL.canParse('/a', 'https://example.com')).toBe(true);
    expect(URL.canParse('not a url')).toBe(false);
  });
});
