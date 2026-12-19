import { describe, expect, it, vi } from 'vitest';
import {
  BackofficeStream,
  MAX_STREAMS_PER_SESSION,
  type StreamClient,
} from '../../src/backoffice/overview/stream.service';

// S6 (security review): one session must not take every live-stream slot of a replica.
function fakeStream(): BackofficeStream {
  const overview = { overview: vi.fn().mockResolvedValue({}) };
  const decisions = { newestCursor: vi.fn().mockResolvedValue(undefined) };
  return new BackofficeStream(overview as never, decisions as never, 3_600_000);
}

function clientOf(session: string): StreamClient {
  return {
    session,
    send: () => true,
    close: () => undefined,
    isAuthorized: () => Promise.resolve(true),
  };
}

describe('back-office stream slots per session', () => {
  it('refuses a session above its cap while another session still fits', async () => {
    const stream = fakeStream();
    const unsubscribe: (() => void)[] = [];
    for (let index = 0; index < MAX_STREAMS_PER_SESSION; index += 1) {
      expect(stream.isFullFor('a')).toBe(false);
      unsubscribe.push(await stream.subscribe(clientOf('a')));
    }
    expect(stream.isFullFor('a')).toBe(true);
    expect(stream.isFullFor('b')).toBe(false);
    unsubscribe[0]?.();
    expect(stream.isFullFor('a')).toBe(false);
    for (const release of unsubscribe) release();
  });
});
