// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { clientAddress, createRateLimiter } from '../../lib/player/rate-limit';
import { isCrossSiteRequest } from '../../lib/same-origin';

describe('rate limiter (T40b, D913)', () => {
  it('allows the limit per window, then answers the seconds to wait, then resets', () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 10_000, now: () => time });
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBe(10);
    expect(limiter.take('b')).toBe(0);
    time = 9_500;
    expect(limiter.take('a')).toBe(1);
    time = 10_000;
    expect(limiter.take('a')).toBe(0);
  });

  it('keeps at most maxKeys keys, forgetting the oldest', () => {
    const time = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3, now: () => time });
    for (const key of ['a', 'b', 'c', 'd']) expect(limiter.take(key)).toBe(0);
    // 'a' was dropped to make room for 'd', so it starts a new window; 'd' is still counted.
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('d')).toBeGreaterThan(0);
  });

  it('keys on the first X-Forwarded-For address', () => {
    const request = (value?: string): Request =>
      new Request(
        'http://web.test/',
        value === undefined ? {} : { headers: { 'x-forwarded-for': value } },
      );
    expect(clientAddress(request('203.0.113.9, 172.31.88.5'))).toBe('203.0.113.9');
    expect(clientAddress(request())).toBe('direct');
  });
});

describe('cross-site refusal (T40b L1)', () => {
  const post = (headers: Record<string, string>): Request =>
    new Request('http://web.test/api/wallet/bet', { method: 'POST', headers });

  it('refuses writes from another site or a sibling subdomain', () => {
    expect(isCrossSiteRequest(post({ 'sec-fetch-site': 'cross-site' }))).toBe(true);
    expect(isCrossSiteRequest(post({ 'sec-fetch-site': 'same-site' }))).toBe(true);
    expect(isCrossSiteRequest(post({ origin: 'https://evil.test', host: 'web.test' }))).toBe(true);
    expect(isCrossSiteRequest(post({ origin: 'null', host: 'web.test' }))).toBe(true);
  });

  it('allows same-origin writes, reads, and callers that are not browser pages', () => {
    expect(isCrossSiteRequest(post({ 'sec-fetch-site': 'same-origin' }))).toBe(false);
    expect(isCrossSiteRequest(post({ origin: 'https://web.test', host: 'web.test' }))).toBe(false);
    expect(isCrossSiteRequest(post({}))).toBe(false);
    const read = new Request('http://web.test/api/demo/wallet', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(isCrossSiteRequest(read)).toBe(false);
  });
});
