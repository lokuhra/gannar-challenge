import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';

// T52 (D133): the demo currency is USD end to end, the simulator included.
describe('simulator currency', () => {
  it('defaults to USD', () => {
    expect(DEFAULT_CONFIG.currency).toBe('USD');
  });
});
