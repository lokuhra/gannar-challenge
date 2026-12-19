import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getMessages } from 'i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationPanel } from '../../features/simulation/simulation-panel';
import { SIMULATION_CAPS } from '../../features/simulation/limits';
import type { SimulationStatus } from '../../features/simulation/manager';
import { OPERATOR, VIEWER } from '../backoffice/fixtures';
import { mockBackoffice } from '../backoffice/mock-api';
import { renderPage } from '../backoffice/render';

const messages = getMessages('en');
const t = messages.backoffice.simulation;

const IDLE: SimulationStatus = {
  state: 'idle',
  sent: 0,
  startedAt: null,
  durationMs: 0,
  elapsedMs: 0,
  result: null,
  errorCode: null,
};
const RUNNING: SimulationStatus = {
  ...IDLE,
  state: 'running',
  sent: 150,
  durationMs: 20_000,
  elapsedMs: 5_000,
  startedAt: '2026-12-18T10:00:00.000Z',
};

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

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function operatorRoutes(
  status: SimulationStatus,
  extra: Record<string, () => Response> = {},
): ReturnType<typeof mockBackoffice> {
  return mockBackoffice({
    'GET /auth/me': () => json(OPERATOR),
    'GET /api/simulation': () => json(status),
    ...extra,
  });
}

describe('SimulationPanel', () => {
  it('is not rendered for the viewer role', async () => {
    const api = mockBackoffice({ 'GET /auth/me': () => json(VIEWER) });
    renderPage(<SimulationPanel />);
    await waitFor(() => {
      expect(api.callsTo('GET', '/auth/me')).toHaveLength(1);
    });
    expect(screen.queryByRole('button', { name: t.start })).not.toBeInTheDocument();
    expect(screen.queryByText(t.title)).not.toBeInTheDocument();
  });

  it('shows the form with the caps as input limits for the operator', async () => {
    operatorRoutes(IDLE);
    renderPage(<SimulationPanel />);
    const rate = await screen.findByLabelText(t.rate);
    expect(rate).toHaveAttribute('max', String(SIMULATION_CAPS.ratePerSecond));
    expect(screen.getByLabelText(t.duration)).toHaveAttribute(
      'max',
      String(SIMULATION_CAPS.durationSeconds),
    );
    expect(screen.getByLabelText(t.players)).toHaveAttribute(
      'max',
      String(SIMULATION_CAPS.players),
    );
    expect(screen.getByLabelText(messages.profile.sharp)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.start })).toBeEnabled();
  });

  it('starts a run with the values of the form', async () => {
    const user = userEvent.setup();
    const api = operatorRoutes(IDLE, { 'POST /api/simulation': () => json(RUNNING, 202) });
    renderPage(<SimulationPanel />);
    const rate = await screen.findByLabelText(t.rate);
    await user.clear(rate);
    await user.type(rate, '50');
    await user.clear(screen.getByLabelText(messages.profile.bot));
    await user.type(screen.getByLabelText(messages.profile.bot), '30');
    await user.click(screen.getByLabelText(t.chaos));
    await user.click(screen.getByRole('button', { name: t.start }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/api/simulation')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/api/simulation')[0]?.body as {
      ratePerSecond: number;
      chaos: boolean;
      mix: Record<string, number>;
    };
    expect(body.ratePerSecond).toBe(50);
    expect(body.chaos).toBe(true);
    expect(body.mix.bot).toBe(30);
  });
});

describe('SimulationPanel while running', () => {
  it('shows progress while running, follows the SSE stream and can stop', async () => {
    const user = userEvent.setup();
    const api = operatorRoutes(RUNNING, {
      'DELETE /api/simulation': () => json({ ...RUNNING, state: 'stopping' }),
    });
    renderPage(<SimulationPanel />);
    const bar = await screen.findByRole('progressbar', { name: t.progress });
    expect(bar).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByRole('button', { name: t.start })).toBeDisabled();
    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(1);
    });
    expect(FakeEventSource.instances[0]?.url).toBe('/api/simulation/stream');
    act(() => {
      FakeEventSource.instances[0]?.emit('progress', { ...RUNNING, elapsedMs: 10_000, sent: 400 });
    });
    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: t.progress })).toHaveAttribute(
        'aria-valuenow',
        '50',
      );
    });
    await user.click(screen.getByRole('button', { name: t.stop }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', '/api/simulation')).toHaveLength(1);
    });
  });

  it('shows the result with the reconciliation verdict in words once finished', async () => {
    operatorRoutes({
      ...IDLE,
      state: 'finished',
      durationMs: 20_000,
      elapsedMs: 20_000,
      sent: 600,
      result: {
        requests: 600,
        accepted: 400,
        rejected: 150,
        replays: 20,
        errors: 0,
        p99Ms: 33.5,
        reconciliationOk: true,
      },
    });
    renderPage(<SimulationPanel />);
    expect(await screen.findByText(t.reconciliationOk)).toBeInTheDocument();
    expect(screen.getByText('600')).toBeInTheDocument();
    expect(screen.getByText('33.5 ms')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.start })).toBeEnabled();
  });
});

describe('SimulationPanel errors', () => {
  it('shows a clear message when a run is already active (409) and when the API refuses the values', async () => {
    const user = userEvent.setup();
    let answer = json({ code: 'INVALID_STATE', message: 'x', requestId: 'r' }, 409);
    operatorRoutes(IDLE, { 'POST /api/simulation': () => answer });
    renderPage(<SimulationPanel />);
    await user.click(await screen.findByRole('button', { name: t.start }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.errors.busy);
    answer = json({ code: 'VALIDATION_FAILED', message: 'x', requestId: 'r' }, 400);
    await user.click(screen.getByRole('button', { name: t.start }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(messages.error.VALIDATION_FAILED);
    });
  });

  it('asks to wait when a run is refused by the cooldown (429, S3)', async () => {
    const user = userEvent.setup();
    operatorRoutes(IDLE, {
      'POST /api/simulation': () =>
        json({ code: 'RATE_LIMITED', message: 'x', requestId: 'r' }, 429),
    });
    renderPage(<SimulationPanel />);
    await user.click(await screen.findByRole('button', { name: t.start }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.errors.cooldown);
  });

  it('does not send values above the caps', async () => {
    const user = userEvent.setup();
    const api = operatorRoutes(IDLE, { 'POST /api/simulation': () => json(RUNNING, 202) });
    renderPage(<SimulationPanel />);
    const rate = await screen.findByLabelText(t.rate);
    await user.clear(rate);
    await user.type(rate, String(SIMULATION_CAPS.ratePerSecond + 1));
    await user.click(screen.getByRole('button', { name: t.start }));
    expect(api.callsTo('POST', '/api/simulation')).toHaveLength(0);
    expect(screen.getByRole('alert')).toHaveTextContent(messages.error.VALIDATION_FAILED);
  });
});
