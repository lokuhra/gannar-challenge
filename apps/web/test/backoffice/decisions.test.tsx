import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { DecisionsPage } from '../../features/backoffice/decisions-page';
import { failure, mockBackoffice, ok } from './mock-api';
import { decisionDetail, decisionSummary } from './fixtures';
import { choose, renderPage } from './render';

const messages = getMessages('en');
const t = messages.backoffice.decisions;

afterEach(() => {
  vi.unstubAllGlobals();
});

const ACCEPTED_ID = '1c0f1e0a-1c3b-4d5e-8f70-123456789abc';

function routes(): Parameters<typeof mockBackoffice>[0] {
  return {
    'GET /decisions': () =>
      ok('listDecisions', {
        items: [
          decisionSummary(),
          decisionSummary({
            decisionId: ACCEPTED_ID,
            reserveId: 'B-2',
            playerId: 'P-calm',
            decision: 'ACCEPTED',
            reasonCodes: [],
            riskLevel: 'LOW',
            stake: '5.00',
          }),
        ],
        nextCursor: 'next-1',
      }),
    'GET /decisions/0b0f1e0a-1c3b-4d5e-8f70-123456789abc': () =>
      ok('getDecision', decisionDetail()),
  };
}

describe('DecisionsPage (CA-4, CA-9)', () => {
  it('lists decisions with outcome, localized reasons and level', async () => {
    mockBackoffice(routes());
    renderPage(<DecisionsPage />);
    const rejected = within((await screen.findByText('P-risky')).closest('tr') as HTMLElement);
    expect(rejected.getByText(messages.decision.REJECTED)).toBeInTheDocument();
    expect(rejected.getByText(messages.reason.STAKE_ABOVE_MAX)).toBeInTheDocument();
    expect(rejected.getByText(messages.riskLevel.HIGH)).toBeInTheDocument();
    expect(rejected.getByText('$80.00')).toBeInTheDocument();
  });

  it('shows each decision in the currency stored in it: an old EUR one stays EUR (D143)', async () => {
    mockBackoffice({
      'GET /decisions': () =>
        ok('listDecisions', {
          items: [
            decisionSummary({ playerId: 'P-old', currency: 'EUR', stake: '80.00' }),
            decisionSummary({
              decisionId: ACCEPTED_ID,
              playerId: 'P-new',
              currency: 'USD',
              stake: '80.00',
            }),
          ],
          nextCursor: null,
        }),
    });
    renderPage(<DecisionsPage />);
    const old = within((await screen.findByText('P-old')).closest('tr') as HTMLElement);
    expect(old.getByText(/€/)).toBeInTheDocument();
    const fresh = within((await screen.findByText('P-new')).closest('tr') as HTMLElement);
    expect(fresh.getByText('$80.00')).toBeInTheDocument();
  });

  it('sends the filters to the API', async () => {
    const api = mockBackoffice(routes());
    renderPage(<DecisionsPage />);
    await screen.findByText('P-risky');
    await choose(t.decision, messages.decision.REJECTED);
    await choose(t.reasonCode, messages.reason.STAKE_ABOVE_MAX);
    await userEvent.type(screen.getByLabelText(t.filterPlayer), 'P-risky');
    await vi.waitFor(() => {
      const last = api.callsTo('GET', '/decisions').at(-1);
      expect(last?.search.get('decision')).toBe('REJECTED');
      expect(last?.search.get('reasonCode')).toBe('STAKE_ABOVE_MAX');
      expect(last?.search.get('playerId')).toBe('P-risky');
    });
  });

  it('loads the next page with the cursor', async () => {
    const api = mockBackoffice(routes());
    renderPage(<DecisionsPage />);
    await userEvent.click(await screen.findByRole('button', { name: t.loadMore }));
    await vi.waitFor(() => {
      expect(api.callsTo('GET', '/decisions').at(-1)?.search.get('cursor')).toBe('next-1');
    });
  });
});

describe('Decision explanation drawer (CA-9)', () => {
  it('opens the explanation drawer: limit checks, signals, rule-set version and stage timings', async () => {
    mockBackoffice(routes());
    renderPage(<DecisionsPage />);
    const row = (await screen.findByText('P-risky')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: t.details }));
    const drawer = within(await screen.findByRole('dialog'));
    const checks = within(await drawer.findByRole('table', { name: t.limitChecks }));
    const failed = within(
      checks.getByText(messages.limitCheck.STAKE_ABOVE_MAX).closest('tr') as HTMLElement,
    );
    expect(failed.getByText('$80.00')).toBeInTheDocument();
    expect(failed.getByText('$50.00')).toBeInTheDocument();
    expect(failed.getByText(t.failed)).toBeInTheDocument();
    expect(checks.getByText(t.passed)).toBeInTheDocument();
    const signals = within(drawer.getByRole('table', { name: t.signals }));
    expect(signals.getByText(messages.signal.STAKE_SPIKE)).toBeInTheDocument();
    expect(drawer.getByText('4')).toBeInTheDocument();
    expect(drawer.getByText(/137/)).toBeInTheDocument();
    const timings = within(drawer.getByRole('table', { name: t.stageTimings }));
    expect(timings.getByText('3.4 ms')).toBeInTheDocument();
    expect(timings.getByText('4.8 ms')).toBeInTheDocument();
  });

  it('shows the odds range as odds, never as an amount of money (T121)', async () => {
    mockBackoffice({
      ...routes(),
      'GET /decisions/0b0f1e0a-1c3b-4d5e-8f70-123456789abc': () =>
        ok(
          'getDecision',
          decisionDetail({
            limitChecks: [
              { code: 'ODDS_OUT_OF_RANGE', value: '1.61', limit: '1.01', isPassed: true },
              { code: 'ODDS_OUT_OF_RANGE', value: '1.61', limit: '1000.00', isPassed: true },
            ],
          }),
        ),
    });
    renderPage(<DecisionsPage />);
    const row = (await screen.findByText('P-risky')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: t.details }));
    const drawer = within(await screen.findByRole('dialog'));
    const checks = within(await drawer.findByRole('table', { name: t.limitChecks }));
    // Both ends are one row since T171
    expect(checks.getByText('1.61')).toBeInTheDocument();
    expect(checks.getByText('1.01 – 1,000.00')).toBeInTheDocument();
    expect(checks.queryByText(/\$/)).not.toBeInTheDocument();
  });
});

describe('Decision explanation of an accumulator, and a failed load', () => {
  it('lists every leg of an accumulator with the combined odds (T136)', async () => {
    mockBackoffice({
      ...routes(),
      'GET /decisions/0b0f1e0a-1c3b-4d5e-8f70-123456789abc': () =>
        ok(
          'getDecision',
          decisionDetail({
            selections: [
              { eventId: 'E-1', market: 'match_winner', odds: '2.00', isLive: false },
              { eventId: 'E-2', market: 'match_winner', odds: '3.50', isLive: false },
            ],
          }),
        ),
    });
    renderPage(<DecisionsPage />);
    const row = (await screen.findByText('P-risky')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: t.details }));
    const drawer = within(await screen.findByRole('dialog'));
    expect(await drawer.findByText(/E-1 · match_winner · 2\.00/)).toBeInTheDocument();
    expect(drawer.getByText(/E-2 · match_winner · 3\.50/)).toBeInTheDocument();
    expect(drawer.getByText(`${messages.slip.totalOdds}: 7.00`)).toBeInTheDocument();
  });

  it('shows an error inside the drawer when the explanation cannot be loaded', async () => {
    mockBackoffice({
      ...routes(),
      'GET /decisions/0b0f1e0a-1c3b-4d5e-8f70-123456789abc': () =>
        failure('getDecision', 404, 'NOT_FOUND'),
    });
    renderPage(<DecisionsPage />);
    const row = (await screen.findByText('P-risky')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: t.details }));
    const drawer = within(await screen.findByRole('dialog'));
    expect(await drawer.findByRole('alert')).toHaveTextContent(messages.backoffice.loadError);
  });
});
