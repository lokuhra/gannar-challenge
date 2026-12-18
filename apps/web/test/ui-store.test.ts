import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../stores/ui-store';

describe('useUiStore', () => {
  beforeEach(() => {
    useUiStore.setState({ selectedPlayerId: null });
  });

  it('keeps the picked demo player as client-only state', () => {
    expect(useUiStore.getState().selectedPlayerId).toBeNull();
    useUiStore.getState().selectPlayer('player-1');
    expect(useUiStore.getState().selectedPlayerId).toBe('player-1');
  });
});
