import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { OverviewPage } from '../../features/backoffice/overview-page';
import { failure, mockBackoffice, ok } from './mock-api';
import { decisionSummary, overview } from './fixtures';
import { renderPage, renderPageReturning } from './render';

const messages = getMessages('en');
const t = messages.backoffice.overview;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, listener: (event: MessageEvent<string>) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  removeEventListener(): void {}
  close(): void {
    this.closed = true;
  }
  emit(name: string, data: unknown): void {
    for (const listener of this.listeners.get(name) ?? []) {
      listener(new MessageEvent(name, { data: JSON.stringify(data) }));
    }
  }
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function figure(label: string): HTMLElement {
  const term = screen.getByText(label, { selector: 'dt' });
  return term.closest('div') as HTMLElement;
}

describe('OverviewPage (spec 004 overview)', () => {
  it('shows rps, accepted vs rejected, p99, players by level, reconciliation and dead letters', async () => {
    mockBackoffice({ 'GET /overview': () => ok('getOverview', overview()) });
    renderPage(<OverviewPage />);
    await screen.findByText(t.requestsPerSecond);
    expect(within(figure(t.requestsPerSecond)).getByText('812.4')).toBeInTheDocument();
    expect(within(figure(t.acceptedLastMinute)).getByText('40,100')).toBeInTheDocument();
    expect(within(figure(t.rejectedLastMinute)).getByText('8,200')).toBeInTheDocument();
    expect(within(figure(t.p99)).getByText('41.2 ms')).toBeInTheDocument();
    expect(within(figure(t.reconciliation)).getByText(t.reconciliationOk)).toBeInTheDocument();
    expect(within(figure(t.deadLetters)).getByText('2')).toBeInTheDocument();
    expect(within(figure(t.instances)).getByText('2')).toBeInTheDocument();
    const levels = within(screen.getByRole('table', { name: t.playersByLevel }));
    expect(levels.getByText(messages.riskLevel.HIGH).closest('tr')).toHaveTextContent('15');
    const reasons = within(screen.getByRole('table', { name: t.rejectionsByReason }));
    expect(reasons.getByText(messages.reason.STAKE_ABOVE_MAX).closest('tr')).toHaveTextContent(
      '5,000',
    );
  });

  it('flags a reconciliation mismatch in words, not only in color', async () => {
    mockBackoffice({
      'GET /overview': () => ok('getOverview', overview({ reconciliationStatus: 'MISMATCH' })),
    });
    renderPage(<OverviewPage />);
    await screen.findByText(t.requestsPerSecond);
    expect(
      within(figure(t.reconciliation)).getByText(t.reconciliationMismatch),
    ).toBeInTheDocument();
  });
});

describe('OverviewPage live stream', () => {
  it('updates from the SSE stream without a reload and lists live decisions', async () => {
    mockBackoffice({ 'GET /overview': () => ok('getOverview', overview()) });
    renderPage(<OverviewPage />);
    await screen.findByText(t.requestsPerSecond);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]?.url).toBe('/api/backoffice/stream');
    expect(screen.getByText(t.noLiveDecisions)).toBeInTheDocument();
    act(() => {
      FakeEventSource.instances[0]?.emit(
        'overview',
        overview({ requestsPerSecond: 1000.5, p99Ms: 55 }),
      );
      FakeEventSource.instances[0]?.emit('decision', decisionSummary({ playerId: 'P-stream' }));
    });
    expect(within(figure(t.requestsPerSecond)).getByText('1,000.5')).toBeInTheDocument();
    expect(within(figure(t.p99)).getByText('55 ms')).toBeInTheDocument();
    expect(screen.getByText('P-stream')).toBeInTheDocument();
    expect(screen.queryByText(t.noLiveDecisions)).not.toBeInTheDocument();
  });

  it('ignores stream messages that do not match the contract', async () => {
    mockBackoffice({ 'GET /overview': () => ok('getOverview', overview()) });
    renderPage(<OverviewPage />);
    await screen.findByText(t.requestsPerSecond);
    act(() => {
      FakeEventSource.instances[0]?.emit('overview', { requestsPerSecond: 'many' });
    });
    expect(within(figure(t.requestsPerSecond)).getByText('812.4')).toBeInTheDocument();
  });

  it('closes the stream when the page goes away', async () => {
    mockBackoffice({ 'GET /overview': () => ok('getOverview', overview()) });
    const { unmount } = renderPageWithUnmount();
    await screen.findByText(t.requestsPerSecond);
    unmount();
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
  });

  it('shows a retry when the overview cannot be loaded', async () => {
    mockBackoffice({ 'GET /overview': () => failure('getOverview', 401, 'UNAUTHORIZED') });
    renderPage(<OverviewPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.backoffice.loadError);
  });
});

function renderPageWithUnmount(): { unmount: () => void } {
  return renderPageReturning(<OverviewPage />);
}
