import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getMessages } from 'i18n';
import { OperationsPage } from '../../features/backoffice/operations-page';
import { failure, mockBackoffice, ok } from './mock-api';
import { operationsView } from './fixtures';
import { renderPage } from './render';

const t = getMessages('en').backoffice.operations;

describe('OperationsPage (T64 live operations)', () => {
  it('shows latency per stage, rejections by reason and the slowest decisions', async () => {
    mockBackoffice({ 'GET /operations': () => ok('getOperations', operationsView()) });
    renderPage(<OperationsPage />);
    const stages = within(await screen.findByRole('table', { name: t.latencyByStage }));
    const total = stages.getByText(t.stage.total).closest('tr') as HTMLElement;
    expect(within(total).getByText('6')).toBeInTheDocument();
    expect(total).toHaveTextContent('13.3');
    const reasons = within(screen.getByRole('table', { name: t.rejectionsByReason }));
    expect(
      reasons.getByText(getMessages('en').reason.STAKE_BELOW_MIN).closest('tr'),
    ).toHaveTextContent('60');
    const worst = within(screen.getByRole('table', { name: t.slowest }));
    const row = worst.getByText('player1').closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('88.5');
    expect(row).toHaveTextContent(getMessages('en').reason.VELOCITY_LIMIT);
  });

  it('draws the request rate as a chart with a text alternative', async () => {
    mockBackoffice({ 'GET /operations': () => ok('getOperations', operationsView()) });
    renderPage(<OperationsPage />);
    const chart = await screen.findByRole('img', { name: new RegExp(t.rateChart) });
    expect(chart).toHaveAccessibleDescription(/120/);
  });

  it('says so when the API fails', async () => {
    mockBackoffice({ 'GET /operations': () => failure('getOperations', 401, 'UNAUTHORIZED') });
    renderPage(<OperationsPage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
