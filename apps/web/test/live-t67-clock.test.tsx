import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MATCH_CLOCK_SPEED, type DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { useSlipStore } from '../features/betting/slip-store';
import { EventFeed } from '../features/sportsbook/event-feed';
import { MatchRow } from '../features/sportsbook/match-row';
import { matchClock, sectionOf } from '../features/sportsbook/model';
import { OddsButton } from '../features/sportsbook/odds-button';
import { AS_OF, fullTime, halfTime, liveMatch, suspended } from './fixtures/live-match';

// T67 lane B, second slice (D927): the clock with seconds, HT and FT, the event feed, the lock on suspended
// markets, all against the committed fixture of lane A's contract.
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');
const asOf = Date.parse(AS_OF);

function Wrapper({ children }: { children: ReactElement }): ReactElement {
  const client = new QueryClient();
  client.setQueryData(['session'], { displayName: 'player1', balance: null });
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NextIntlClientProvider>
  );
}

describe('matchClock', () => {
  it('ticks from asOf at the accelerated speed while the match runs, with seconds', () => {
    const live = liveMatch();
    expect(matchClock(live, asOf)).toMatchObject({ text: '10:00', phase: '1H' });
    const threeSecondsLater = asOf + 3000;
    // 3 real seconds = 10 match seconds
    expect(matchClock(live, threeSecondsLater)?.text).toBe('10:10');
    expect(MATCH_CLOCK_SPEED * 3).toBeCloseTo(10);
  });

  it('does not run past the end of the half, and does not tick at half time or full time', () => {
    const late = liveMatch({
      live: {
        minute: 45,
        homeScore: 0,
        awayScore: 0,
        elapsedSeconds: 2695,
        running: true,
        events: [],
      },
    });
    expect(matchClock(late, asOf + 60_000)?.text).toBe('45:00');
    expect(matchClock(halfTime(), asOf + 60_000)).toMatchObject({ phase: 'HT', text: 'HT' });
    expect(matchClock(fullTime(), asOf + 60_000)).toMatchObject({ phase: 'FT', text: 'FT' });
  });

  it('has no clock before kickoff', () => {
    expect(
      matchClock({ ...liveMatch(), isLive: false, phase: 'PRE', live: undefined }, asOf),
    ).toBeNull();
  });
});

describe('sections', () => {
  it('keeps a match at full time in the live section, and a pre-match one out of it', () => {
    expect(sectionOf(fullTime(), new Date(asOf))).toBe('live');
    expect(
      sectionOf({ ...liveMatch(), isLive: false, phase: 'PRE', live: undefined }, new Date(asOf)),
    ).not.toBe('live');
  });
});

describe('the match row', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.setSystemTime(asOf);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const row = (match: DemoMatch): ReactElement => (
    <Wrapper>
      <MatchRow match={match} columns={['match_winner', 'match_winner']} />
    </Wrapper>
  );

  it('shows the period and the clock with seconds, and keeps ticking every second', () => {
    render(row(liveMatch()));
    expect(screen.getByText(/1H \| 10:00/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText(/1H \| 10:10/)).toBeInTheDocument();
  });

  it('says HT at half time and FT with the final score and no odds at full time', () => {
    const { unmount } = render(row(halfTime()));
    expect(screen.getByText(en.sportsbook.halfTime)).toBeInTheDocument();
    unmount();
    render(row(fullTime()));
    expect(screen.getByText(en.sportsbook.fullTime)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Lions 2, Tigers 1/ })).toBeInTheDocument();
    expect(screen.getByText(en.sportsbook.matchFinished)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\d\.\d\d$/ })).not.toBeInTheDocument();
  });
});

describe('the event feed', () => {
  it('lists goals, cards and corners with their minute, newest first', () => {
    render(
      <Wrapper>
        <EventFeed match={liveMatch()} />
      </Wrapper>,
    );
    const items = within(screen.getByRole('list', { name: en.sportsbook.eventFeed })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("9'");
    expect(items[0]).toHaveTextContent(en.sportsbook.events.YELLOW_CARD);
    expect(items[0]).toHaveTextContent('Tigers');
    expect(items[1]).toHaveTextContent("7'");
    expect(items[1]).toHaveTextContent(en.sportsbook.events.GOAL);
  });

  it('says nothing has happened yet, or renders nothing without a live state', () => {
    const { container, rerender } = render(
      <Wrapper>
        <EventFeed
          match={liveMatch({
            live: {
              minute: 1,
              elapsedSeconds: 0,
              running: true,
              homeScore: 0,
              awayScore: 0,
              events: [],
            },
          })}
        />
      </Wrapper>,
    );
    expect(screen.getByText(en.sportsbook.noEvents)).toBeInTheDocument();
    rerender(
      <Wrapper>
        <EventFeed match={{ ...liveMatch(), live: undefined }} />
      </Wrapper>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('suspended markets', () => {
  beforeEach(() => {
    useSlipStore.getState().clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(asOf);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const button = (match: DemoMatch): ReactElement => {
    const market = match.markets[0];
    const selection = market?.selections[0];
    if (market === undefined || selection === undefined) throw new Error('fixture');
    return (
      <Wrapper>
        <OddsButton match={match} market={market} selection={selection} variant="wide" />
      </Wrapper>
    );
  };

  it('shows a lock, disables the odd and does not add it to the slip while the suspension lasts', async () => {
    render(button(suspended(new Date(asOf + 5000).toISOString())));
    const odd = screen.getByRole('button', { name: new RegExp(en.sportsbook.marketLocked) });
    expect(odd).toBeDisabled();
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) })
      .click(odd)
      .catch(() => undefined);
    expect(useSlipStore.getState().selections).toHaveLength(0);
  });

  it('unlocks by itself when the suspension time passes, before the next poll', () => {
    render(button(suspended(new Date(asOf + 5000).toISOString())));
    expect(
      screen.getByRole('button', { name: new RegExp(en.sportsbook.marketLocked) }),
    ).toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole('button', { name: /1\.80/ })).toBeEnabled();
  });
});
