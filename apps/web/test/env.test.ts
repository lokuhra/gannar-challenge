import { describe, expect, it } from 'vitest';
import { parseServerEnv } from '../lib/env';

describe('parseServerEnv', () => {
  it('requires the API url and the provider key', () => {
    expect(() => parseServerEnv({})).toThrow();
    expect(() => parseServerEnv({ API_BASE_URL: 'http://api:3000' })).toThrow();
  });

  it('returns the validated settings', () => {
    expect(
      parseServerEnv({ API_BASE_URL: 'http://api:3000/', PROVIDER_API_KEY: 'k'.repeat(16) }),
    ).toEqual({ apiBaseUrl: 'http://api:3000', providerApiKey: 'k'.repeat(16) });
  });

  it('rejects a short provider key', () => {
    expect(() =>
      parseServerEnv({ API_BASE_URL: 'http://api:3000', PROVIDER_API_KEY: 'short' }),
    ).toThrow();
  });
});
