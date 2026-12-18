import { describe, expect, it } from 'vitest';
import { buildCsp, SECURITY_HEADERS } from '../lib/csp';

describe('buildCsp', () => {
  const production = buildCsp('abc123', false);
  const directive = (name: string): string =>
    production
      .split('; ')
      .find((part) => part.startsWith(`${name} `))
      ?.slice(name.length + 1) ?? '';

  it('allows scripts only with the request nonce and never unsafe-inline', () => {
    expect(directive('script-src')).toContain("'nonce-abc123'");
    expect(directive('script-src')).toContain("'strict-dynamic'");
    expect(directive('script-src')).not.toContain('unsafe-inline');
    expect(directive('script-src')).not.toContain('unsafe-eval');
  });

  it('locks down framing, base uri, forms and objects', () => {
    expect(directive('frame-ancestors')).toBe("'none'");
    expect(directive('base-uri')).toBe("'self'");
    expect(directive('form-action')).toBe("'self'");
    expect(directive('object-src')).toBe("'none'");
    expect(directive('default-src')).toBe("'self'");
  });

  it('allows unsafe-eval only in development (React refresh)', () => {
    expect(buildCsp('n', true)).toContain("'unsafe-eval'");
  });
});

describe('SECURITY_HEADERS', () => {
  it('sets the baseline hardening headers', () => {
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(SECURITY_HEADERS['Strict-Transport-Security']).toContain('max-age=');
    expect(SECURITY_HEADERS['Permissions-Policy']).toContain('camera=()');
  });
});
