import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { PlayerDetail } from '../../features/backoffice/player-detail';
import { PlayersPage } from '../../features/backoffice/players-page';
import { failure, mockBackoffice, ok } from './mock-api';
import { OPERATOR, VIEWER, playerDetail, playerSummary } from './fixtures';
import { choose, renderPage } from './render';

const messages = getMessages('en');
const t = messages.backoffice;

afterEach(() => {
  vi.unstubAllGlobals();
});

function routes(role = OPERATOR): Parameters<typeof mockBackoffice>[0] {
  return {
    'GET /auth/me': () => ok('me', role),
    'GET /players': () =>
      ok('listPlayers', {
        items: [
          playerSummary(),
          playerSummary({
            playerId: 'P-calm',
            displayName: 'Carl Calm',
            isRisky: false,
            level: 'LOW',
            score: 4,
            topSignals: [],
            requestsAnalysed: 12,
            openExposure: '0.00',
          }),
        ],
        nextCursor: null,
      }),
  };
}

function detailRoutes(role = OPERATOR): Parameters<typeof mockBackoffice>[0] {
  return {
    'GET /auth/me': () => ok('me', role),
    'GET /players/P-risky': () => ok('getPlayer', playerDetail()),
  };
}

describe('PlayersPage (CA-4)', () => {
  it('shows risk, level badge, score, top signals, requests analysed, balance and exposure', async () => {
    mockBackoffice(routes());
    renderPage(<PlayersPage />);
    const row = (await screen.findByText('Rita Risky')).closest('tr');
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement);
    expect(cells.getByText(t.players.riskYes)).toBeInTheDocument();
    expect(cells.getByText(messages.riskLevel.HIGH)).toBeInTheDocument();
    expect(cells.getByText('82')).toBeInTheDocument();
    expect(cells.getByText(messages.signal.STAKE_SPIKE)).toBeInTheDocument();
    expect(cells.getByText(messages.signal.BURST_CADENCE)).toBeInTheDocument();
    expect(cells.getByText('137')).toBeInTheDocument();
    expect(cells.getByText('$460.00')).toBeInTheDocument();
    expect(cells.getByText('$75.50')).toBeInTheDocument();
    const calm = within((await screen.findByText('Carl Calm')).closest('tr') as HTMLElement);
    expect(calm.getByText(t.players.riskNo)).toBeInTheDocument();
    expect(calm.getByText(t.players.noSignals)).toBeInTheDocument();
  });
});

describe('PlayersPage cards and currency (T53a)', () => {
  it('labels every cell with its column, so a phone shows each row as a card (T53a)', async () => {
    mockBackoffice(routes());
    renderPage(<PlayersPage />);
    const row = (await screen.findByText('Rita Risky')).closest('tr') as HTMLElement;
    const labels = [...row.querySelectorAll('td')].map((cell) => cell.dataset['label']);
    expect(labels).toEqual([
      messages.common.player,
      messages.common.status,
      t.players.level,
      messages.common.score,
      t.players.topSignals,
      t.players.requests,
      messages.common.balance,
      messages.common.exposure,
    ]);
  });

  it('writes the money of each row in that row currency (T53a)', async () => {
    mockBackoffice({
      ...routes(),
      'GET /players': () =>
        ok('listPlayers', {
          items: [
            playerSummary({
              balance: { ...playerSummary().balance, currency: 'EUR', available: '10.00' },
            }),
            playerSummary({
              playerId: 'P-usd',
              displayName: 'Uma Usd',
              balance: { ...playerSummary().balance, currency: 'USD', available: '20.00' },
            }),
          ],
          nextCursor: null,
        }),
    });
    renderPage(<PlayersPage />);
    const eur = within((await screen.findByText('Rita Risky')).closest('tr') as HTMLElement);
    expect(eur.getByText(/€10\.00/)).toBeInTheDocument();
    const usd = within((await screen.findByText('Uma Usd')).closest('tr') as HTMLElement);
    expect(usd.getByText('$20.00')).toBeInTheDocument();
  });

  it('links each player to its detail page', async () => {
    mockBackoffice(routes());
    renderPage(<PlayersPage />);
    const link = await screen.findByRole('link', { name: 'Rita Risky' });
    expect(link).toHaveAttribute('href', '/backoffice/players/P-risky');
  });
});

describe('PlayersPage filters and errors', () => {
  it('sends the filters to the API and drops the empty ones', async () => {
    const api = mockBackoffice(routes());
    renderPage(<PlayersPage />);
    await screen.findByText('Rita Risky');
    await choose(messages.common.level, messages.riskLevel.HIGH);
    await userEvent.click(screen.getByLabelText(t.players.onlyRisky));
    await vi.waitFor(() => {
      const last = api.callsTo('GET', '/players').at(-1);
      expect(last?.search.get('level')).toBe('HIGH');
      expect(last?.search.get('isRisky')).toBe('true');
      expect(last?.search.has('search')).toBe(false);
    });
  });

  it('shows a retry button when the list cannot be loaded', async () => {
    mockBackoffice({
      ...routes(),
      'GET /players': () => failure('listPlayers', 401, 'UNAUTHORIZED'),
    });
    renderPage(<PlayersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(t.loadError);
    expect(screen.getByRole('button', { name: messages.common.retry })).toBeInTheDocument();
  });
});

describe('PlayerDetail (CA-4)', () => {
  it('shows the signal breakdown with value against threshold, effective limits, level history and decisions', async () => {
    mockBackoffice(detailRoutes());
    renderPage(<PlayerDetail playerId="P-risky" />);
    const signals = within(await screen.findByRole('table', { name: t.players.signalBreakdown }));
    const spike = within(
      signals.getByText(messages.signal.STAKE_SPIKE).closest('tr') as HTMLElement,
    );
    expect(spike.getByText('7.5')).toBeInTheDocument();
    expect(spike.getByText('5')).toBeInTheDocument();
    expect(screen.getByText(/137/)).toBeInTheDocument();
    const limits = within(screen.getByRole('table', { name: t.players.effectiveLimits }));
    expect(limits.getByText(messages.reason.STAKE_ABOVE_MAX)).toBeInTheDocument();
    expect(limits.getByText('$50.00')).toBeInTheDocument();
    const history = within(screen.getByRole('table', { name: t.players.levelHistory }));
    expect(history.getAllByRole('row')).toHaveLength(3);
    const decisions = within(screen.getByRole('table', { name: t.players.recentDecisions }));
    expect(decisions.getByText(messages.decision.REJECTED)).toBeInTheDocument();
  });
});

describe('PlayerDetail top-ups (T55b)', () => {
  it('lists top-ups as their own entries with the balance after each, or says there are none', async () => {
    mockBackoffice({
      ...detailRoutes(),
      'GET /players/P-risky': () =>
        ok(
          'getPlayer',
          playerDetail({
            topups: [
              { amount: '800.00', balanceAfter: '1000.00', createdAt: '2026-12-18T10:00:00.000Z' },
            ],
          }),
        ),
    });
    renderPage(<PlayerDetail playerId="P-risky" />);
    const table = within(await screen.findByRole('table', { name: t.players.topups }));
    expect(table.getByText('$800.00')).toBeInTheDocument();
    expect(table.getByText('$1,000.00')).toBeInTheDocument();
  });

  it('says so when the player never topped up', async () => {
    mockBackoffice(detailRoutes());
    renderPage(<PlayerDetail playerId="P-risky" />);
    expect(await screen.findByText(t.players.noTopups)).toBeInTheDocument();
  });
});

describe('PlayerDetail override (CA-5, CA-6)', () => {
  it('lets the operator override the level with a required reason', async () => {
    const api = mockBackoffice({
      ...detailRoutes(),
      'PUT /players/P-risky/level-override': () =>
        ok('setLevelOverride', playerDetail({ level: 'BLOCKED', isLevelOverridden: true })),
    });
    renderPage(<PlayerDetail playerId="P-risky" />);
    await userEvent.click(await screen.findByRole('button', { name: t.players.overrideTitle }));
    const dialog = within(await screen.findByRole('dialog'));
    await choose(t.players.overrideLevel, messages.riskLevel.BLOCKED, dialog);
    await userEvent.type(dialog.getByLabelText(t.players.overrideReason), 'abc');
    await userEvent.click(dialog.getByRole('button', { name: t.players.overrideApply }));
    expect(dialog.getByText(t.players.overrideReasonTooShort)).toBeInTheDocument();
    expect(api.callsTo('PUT', '/players/P-risky/level-override')).toHaveLength(0);
    await userEvent.type(dialog.getByLabelText(t.players.overrideReason), 'de and more');
    await userEvent.click(dialog.getByRole('button', { name: t.players.overrideApply }));
    await vi.waitFor(() => {
      expect(api.callsTo('PUT', '/players/P-risky/level-override')[0]?.body).toEqual({
        level: 'BLOCKED',
        reason: 'abcde and more',
      });
    });
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('offers to clear an existing override', async () => {
    const api = mockBackoffice({
      ...detailRoutes(),
      'GET /players/P-risky': () =>
        ok(
          'getPlayer',
          playerDetail({
            isLevelOverridden: true,
            override: { level: 'BLOCKED', reason: 'manual', setBy: 'operator' },
          }),
        ),
      'PUT /players/P-risky/level-override': () => ok('setLevelOverride', playerDetail()),
    });
    renderPage(<PlayerDetail playerId="P-risky" />);
    expect(await screen.findByText(t.players.overridden)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: t.players.overrideTitle }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText(t.players.overrideReason), 'back to automatic');
    await userEvent.click(dialog.getByRole('button', { name: t.players.overrideClear }));
    await vi.waitFor(() => {
      expect(api.callsTo('PUT', '/players/P-risky/level-override')[0]?.body).toEqual({
        level: null,
        reason: 'back to automatic',
      });
    });
  });

  it('hides the override control from the viewer role (CA-6)', async () => {
    mockBackoffice(detailRoutes(VIEWER));
    renderPage(<PlayerDetail playerId="P-risky" />);
    await screen.findByRole('table', { name: t.players.signalBreakdown });
    expect(screen.queryByRole('button', { name: t.players.overrideTitle })).not.toBeInTheDocument();
  });
});
