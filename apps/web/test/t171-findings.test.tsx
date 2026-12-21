import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { DecisionsPage } from '../features/backoffice/decisions-page';
import { OverviewPage } from '../features/backoffice/overview-page';
import { MatchRow } from '../features/sportsbook/match-row';
import { sectionCounts } from '../features/sportsbook/model';
import { decisionDetail, decisionSummary, overview } from './backoffice/fixtures';
import { mockBackoffice, ok } from './backoffice/mock-api';
import { renderPage } from './backoffice/render';

// T171: what the deployed UI check saw by eye.

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const NOW = new Date('2026-12-20T20:00:00.000Z');

const match = (overrides: Partial<DemoMatch> = {}): DemoMatch => ({
  matchId: 'E-1',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: '2026-12-20T19:00:00.000Z',
  isLive: true,
  phase: '2H',
  asOf: NOW.toISOString(),
  markets: [
    {
      market: 'match_winner',
      isLive: true,
      isSuspended: false,
      selections: [
        { selectionId: 'home', label: 'home', odds: '3.00' },
        { selectionId: 'away', label: 'away', odds: '1.01', closed: true },
      ],
    },
  ],
  ...overrides,
});

describe('the Live tab count (T171)', () => {
  it('leaves out a finished match, which stays listed under Live', () => {
    const matches = [match(), match({ matchId: 'E-2', isLive: false, phase: 'FT', markets: [] })];
    expect(sectionCounts(matches, NOW).live).toBe(1);
  });
});

function renderRow(row: DemoMatch, locale: Locale): void {
  const ui: ReactElement = <MatchRow match={row} columns={['match_winner', 'total_goals:2.5']} />;
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('a closed market or selection says so on the live list (T171)', () => {
  it.each([
    ['en', 'Closed'],
    ['es', 'Cerrado'],
    ['pt', 'Fechado'],
  ] as const)('%s: "%s" with an explanation, not a dash', (locale, label) => {
    renderRow(match(), locale);
    const labels = screen.getAllByText(label);
    // the market that is gone, and the selection the server flags as closed
    expect(labels).toHaveLength(2);
    for (const shown of labels) expect(shown.closest('[title]')).not.toBeNull();
    expect(screen.queryByText('–')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: new RegExp(label) })).toBeDisabled();
  });

  it('keeps the dash for a market a match before kickoff does not offer', () => {
    renderRow(match({ isLive: false, phase: 'PRE' }), 'en');
    expect(screen.getByText('–')).toBeInTheDocument();
  });
});

function stubEventSource(): void {
  beforeEach(() => {
    vi.stubGlobal(
      'EventSource',
      class {
        addEventListener(): void {}
        removeEventListener(): void {}
        close(): void {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
}

const DECISION_ID = '0b0f1e0a-1c3b-4d5e-8f70-123456789abc';

/** Opens the drawer of one decision with a two-ended odds range and no signals; returns its checks table. */
async function openChecks(locale: Locale): Promise<HTMLElement> {
  const messages = getMessages(locale);
  mockBackoffice({
    'GET /decisions': () =>
      ok('listDecisions', { items: [decisionSummary({ decisionId: DECISION_ID })] }),
    [`GET /decisions/${DECISION_ID}`]: () =>
      ok(
        'getDecision',
        decisionDetail({
          limitChecks: [
            { code: 'ODDS_OUT_OF_RANGE', value: '1.04', limit: '1.01', isPassed: true },
            { code: 'ODDS_OUT_OF_RANGE', value: '1001.50', limit: '1000.00', isPassed: false },
            { code: 'PAYOUT_MISMATCH', value: '1.04', limit: '1.04', isPassed: true },
          ],
          signals: [],
        }),
      ),
  });
  renderPage(<DecisionsPage />, locale);
  await userEvent.click(
    await screen.findByRole('button', { name: messages.backoffice.decisions.details }),
  );
  const drawer = within(await screen.findByRole('dialog'));
  return drawer.findByRole('table', { name: messages.backoffice.decisions.limitChecks });
}

describe('the decision explanation (T171)', () => {
  stubEventSource();

  it('shows one odds range row, failed when either end failed', async () => {
    const en = getMessages('en');
    const checks = within(await openChecks('en'));
    const rows = checks.getAllByText(en.limitCheck.ODDS_OUT_OF_RANGE);
    expect(rows).toHaveLength(1);
    const row = within(rows[0]?.closest('tr') as HTMLElement);
    expect(row.getByText('1.04 – 1,001.50')).toBeInTheDocument();
    expect(row.getByText('1.01 – 1,000.00')).toBeInTheDocument();
    expect(row.getByText(en.backoffice.decisions.failed)).toBeInTheDocument();
  });

  it('writes odds with the decimal comma in Spanish', async () => {
    const checks = within(await openChecks('es'));
    expect(checks.getByText('1,04 – 1001,50')).toBeInTheDocument();
    expect(checks.getByText('1,01 – 1000,00')).toBeInTheDocument();
  });

  it('says there are no signals instead of an empty table', async () => {
    await openChecks('en');
    const en = getMessages('en');
    const signals = within(screen.getByRole('table', { name: en.backoffice.decisions.signals }));
    expect(signals.getByText(en.backoffice.players.noSignals)).toBeInTheDocument();
  });
});

describe('empty back office tables (T171)', () => {
  stubEventSource();

  it.each([
    ['en', 'No rejections in the last minute'],
    ['es', 'Sin rechazos en el último minuto'],
    ['pt', 'Nenhuma recusa no último minuto'],
  ] as const)('%s: rejections by reason says "%s"', async (locale, text) => {
    mockBackoffice({
      'GET /overview': () => ok('getOverview', overview({ rejectionsByReason: {} })),
    });
    renderPage(<OverviewPage />, locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
