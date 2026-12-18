import { describe, expect, it } from 'vitest';
import { LOCALE_COOKIE } from 'i18n';
import { resolveLocale } from '../lib/locale';
import { POST } from '../app/api/locale/route';

describe('resolveLocale', () => {
  it('prefers a valid cookie', () => {
    expect(resolveLocale({ cookieValue: 'pt', acceptLanguage: 'es' })).toBe('pt');
  });

  it('falls back to Accept-Language when the cookie is missing or invalid', () => {
    expect(resolveLocale({ cookieValue: 'xx', acceptLanguage: 'es-AR,es;q=0.9,en;q=0.8' })).toBe(
      'es',
    );
    expect(resolveLocale({ cookieValue: undefined, acceptLanguage: 'pt-BR' })).toBe('pt');
  });

  it('falls back to the default locale', () => {
    expect(resolveLocale({ cookieValue: undefined, acceptLanguage: 'fr' })).toBe('en');
    expect(resolveLocale({ cookieValue: undefined, acceptLanguage: null })).toBe('en');
  });
});

describe('POST /api/locale', () => {
  const call = (body: unknown): Promise<Response> =>
    POST(
      new Request('http://localhost/api/locale', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

  it('stores the chosen locale in a cookie', async () => {
    const response = await call({ locale: 'es' });
    expect(response.status).toBe(204);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${LOCALE_COOKIE}=es`);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('rejects an unknown locale and sets no cookie', async () => {
    const response = await call({ locale: 'fr' });
    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects a malformed body', async () => {
    const response = await POST(
      new Request('http://localhost/api/locale', { method: 'POST', body: 'nope' }),
    );
    expect(response.status).toBe(400);
  });
});
