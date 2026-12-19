import { act, render, screen } from '@testing-library/react';
import type { DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { bettingApi } from '../features/betting/betting-api';
import { MatchClock } from '../features/sportsbook/match-clock';
import { AS_OF, halfTime, liveMatch } from './fixtures/live-match';

// T100: the live clock runs smoothly, on the browser's own clock, and never steps back on a poll.
const en = getMessages('en');
const asOf = Date.parse(AS_OF);

const view = (match: DemoMatch): ReactElement => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <MatchClock match={match} />
  </NextIntlClientProvider>
);

/** A later server state: `elapsedSeconds` computed at `AS_OF + afterMs`. */
function state(
  afterMs: number,
  elapsedSeconds: number,
  phase: DemoMatch['phase'] = '1H',
): DemoMatch {
  const base = liveMatch();
  if (base.live === undefined) throw new Error('fixture');
  return {
    ...base,
    phase,
    asOf: new Date(asOf + afterMs).toISOString(),
    live: { ...base.live, elapsedSeconds, running: phase === '1H' || phase === '2H' },
  };
}

const clockText = (): string => screen.getByText(/\||HT|Half|Full/).textContent;
const advance = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.setSystemTime(asOf);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('the smooth live clock', () => {
  it('shows every match second', () => {
    render(view(liveMatch()));
    const seen = new Set<string>([clockText()]);
    for (let step = 0; step < 62; step += 1) {
      advance(50);
      seen.add(clockText());
    }
    const expected = Array.from({ length: 11 }, (_, i) => `1H | 10:${String(i).padStart(2, '0')}`);
    expect([...seen]).toEqual(expected);
  });

  it.each([-60_000, 60_000])('ignores a browser clock skewed by %i ms', (skew) => {
    vi.setSystemTime(asOf + skew);
    render(view(liveMatch()));
    expect(clockText()).toBe('1H | 10:00');
    advance(3000);
    expect(clockText()).toBe('1H | 10:10');
  });

  it('counts from when the state arrived, not from when it was first drawn', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json([liveMatch()])));
    await bettingApi.getMatches();
    advance(3000);
    render(view(liveMatch()));
    expect(clockText()).toBe('1H | 10:10');
  });

  it('runs a timer only for a running match on a visible tab', () => {
    const idle = render(view(halfTime()));
    expect(vi.getTimerCount()).toBe(0);
    idle.unmount();
    render(view(liveMatch()));
    expect(vi.getTimerCount()).toBe(1);
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    advance(3000);
    setVisibility('visible');
    expect(vi.getTimerCount()).toBe(1);
    expect(clockText()).toBe('1H | 10:10');
  });
});

describe('the live clock across polls', () => {
  it('never goes back when a poll arrives a little behind, and catches up', () => {
    const { rerender } = render(view(liveMatch()));
    advance(3000);
    rerender(view(state(3000, 608)));
    expect(clockText()).toBe('1H | 10:10');
    advance(900);
    expect(clockText()).toBe('1H | 10:11');
  });

  it('keeps the shown value when the row is mounted again', () => {
    const first = render(view(liveMatch()));
    advance(3000);
    first.unmount();
    render(view(state(3000, 608)));
    expect(clockText()).toBe('1H | 10:10');
  });

  it('follows the server across half time and the second half, and after a real step back', () => {
    const { rerender } = render(view(state(0, 2698)));
    advance(3000);
    expect(clockText()).toBe('1H | 45:00');
    rerender(view(halfTime()));
    expect(clockText()).toBe(en.sportsbook.halfTime);
    rerender(view(state(9000, 2700, '2H')));
    expect(clockText()).toBe('2H | 45:00');
    rerender(view(state(12_000, 3000, '2H')));
    expect(clockText()).toBe('2H | 50:00');
    rerender(view(state(15_000, 2800, '2H')));
    expect(clockText()).toBe('2H | 46:40');
  });
});
