import { describe, expect, it } from 'vitest';
import { safeJoin } from '../lib/proxy-route';

describe('safeJoin', () => {
  it('joins plain segments', () => {
    expect(safeJoin(['players', 'p-1'])).toBe('players/p-1');
  });

  it('rejects traversal, dots, slashes and empty paths', () => {
    expect(safeJoin([])).toBeNull();
    expect(safeJoin(['..', 'x'])).toBeNull();
    expect(safeJoin(['a/b'])).toBeNull();
    expect(safeJoin(['a.b'])).toBeNull();
    expect(safeJoin(['%2e%2e'])).toBeNull();
  });
});
