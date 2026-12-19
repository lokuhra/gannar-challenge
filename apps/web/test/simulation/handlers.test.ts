import type { Operator } from 'contracts';
import { describe, expect, it, vi } from 'vitest';
import { createSimulationHandlers } from '../../features/simulation/handlers';
import { SIMULATION_CAPS } from '../../features/simulation/limits';
import {
  SimulationBusyError,
  SimulationCooldownError,
  type SimulationStatus,
} from '../../features/simulation/manager';

const OPERATOR: Operator = { username: 'operator', role: 'operator' };
const VIEWER: Operator = { username: 'viewer', role: 'viewer' };

const IDLE: SimulationStatus = {
  state: 'idle',
  sent: 0,
  startedAt: null,
  durationMs: 0,
  elapsedMs: 0,
  result: null,
  errorCode: null,
};
const RUNNING: SimulationStatus = { ...IDLE, state: 'running', durationMs: 20_000 };
const FINISHED: SimulationStatus = { ...RUNNING, state: 'finished' };

const BODY = {
  ratePerSecond: 20,
  durationSeconds: 20,
  players: 10,
  mix: { casual: 1, sharp: 1 },
  chaos: false,
};

type Manager = Parameters<typeof createSimulationHandlers>[0]['manager'];
interface Setup {
  manager: { [K in keyof Manager]: ReturnType<typeof vi.fn<Manager[K]>> };
  handlers: ReturnType<typeof createSimulationHandlers>;
  listeners: Set<(status: SimulationStatus) => void>;
}

function setup(user: Operator | null, status: SimulationStatus = IDLE): Setup {
  const listeners = new Set<(status: SimulationStatus) => void>();
  const manager = {
    start: vi.fn(() => RUNNING),
    stop: vi.fn(() => ({ ...RUNNING, state: 'stopping' as const })),
    status: vi.fn(() => status),
    subscribe: vi.fn((listener: (status: SimulationStatus) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
  };
  const handlers = createSimulationHandlers({
    manager,
    authenticate: () => Promise.resolve(user),
  });
  return { manager, handlers, listeners };
}

function post(body: unknown): Request {
  return new Request('http://web/api/simulation', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/simulation', () => {
  it('answers 401 without an operator session and starts nothing', async () => {
    const { handlers, manager } = setup(null);
    const response = await handlers.start(post(BODY));
    expect(response.status).toBe(401);
    expect(manager.start).not.toHaveBeenCalled();
  });

  it('answers 403 to the viewer role and starts nothing', async () => {
    const { handlers, manager } = setup(VIEWER);
    const response = await handlers.start(post(BODY));
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe('FORBIDDEN');
    expect(manager.start).not.toHaveBeenCalled();
  });

  it('starts a run for the operator and answers 202 with the status', async () => {
    const { handlers, manager } = setup(OPERATOR);
    const response = await handlers.start(post(BODY));
    expect(response.status).toBe(202);
    expect(manager.start).toHaveBeenCalledWith(BODY);
    expect(((await response.json()) as SimulationStatus).state).toBe('running');
  });

  it('rejects a request above the caps with 400 and field details', async () => {
    const { handlers, manager } = setup(OPERATOR);
    const response = await handlers.start(
      post({ ...BODY, ratePerSecond: SIMULATION_CAPS.ratePerSecond + 1 }),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as {
      code: string;
      details: { path: string }[];
    };
    expect(payload.code).toBe('VALIDATION_FAILED');
    expect(payload.details.map((detail) => detail.path)).toContain('ratePerSecond');
    expect(manager.start).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON with 400', async () => {
    const { handlers, manager } = setup(OPERATOR);
    const response = await handlers.start(post('{not json'));
    expect(response.status).toBe(400);
    expect(manager.start).not.toHaveBeenCalled();
  });
});

describe('POST /api/simulation when a run cannot start', () => {
  it('answers 409 when a run is already active', async () => {
    const { handlers, manager } = setup(OPERATOR);
    manager.start.mockImplementation(() => {
      throw new SimulationBusyError();
    });
    const response = await handlers.start(post(BODY));
    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe('INVALID_STATE');
  });

  it('answers 429 with Retry-After during the cooldown (S3)', async () => {
    const { handlers, manager } = setup(OPERATOR);
    manager.start.mockImplementation(() => {
      throw new SimulationCooldownError(12);
    });
    const response = await handlers.start(post(BODY));
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('12');
    expect(((await response.json()) as { code: string }).code).toBe('RATE_LIMITED');
  });
});

describe('DELETE /api/simulation', () => {
  it('only the operator can stop', async () => {
    const request = new Request('http://web/api/simulation', { method: 'DELETE' });
    const denied = setup(VIEWER);
    expect((await denied.handlers.stop(request)).status).toBe(403);
    expect(denied.manager.stop).not.toHaveBeenCalled();
    const anonymous = setup(null);
    expect((await anonymous.handlers.stop(request)).status).toBe(401);
    const allowed = setup(OPERATOR);
    const response = await allowed.handlers.stop(request);
    expect(response.status).toBe(200);
    expect(allowed.manager.stop).toHaveBeenCalled();
  });
});

describe('GET /api/simulation', () => {
  it('needs a session and returns the current status', async () => {
    const request = new Request('http://web/api/simulation');
    expect((await setup(null).handlers.status(request)).status).toBe(401);
    const response = await setup(VIEWER, FINISHED).handlers.status(request);
    expect(response.status).toBe(200);
    expect(((await response.json()) as SimulationStatus).state).toBe('finished');
  });
});

describe('GET /api/simulation/stream', () => {
  async function readAll(response: Response): Promise<string> {
    return response.text();
  }

  it('needs a session', async () => {
    const response = await setup(null).handlers.stream(new Request('http://web/s'));
    expect(response.status).toBe(401);
  });

  it('sends the current status as an SSE progress event and closes when the run is over', async () => {
    const response = await setup(OPERATOR, FINISHED).handlers.stream(new Request('http://web/s'));
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const text = await readAll(response);
    expect(text).toContain('event: progress');
    expect(text).toContain('"state":"finished"');
  });

  it('keeps streaming updates while running and closes after the final one', async () => {
    const { handlers, listeners } = setup(OPERATOR, RUNNING);
    const response = await handlers.stream(new Request('http://web/s'));
    const reading = readAll(response);
    await vi.waitFor(() => {
      expect(listeners.size).toBe(1);
    });
    for (const listener of listeners) listener({ ...RUNNING, sent: 10 });
    for (const listener of listeners) listener(FINISHED);
    const text = await reading;
    expect(text).toContain('"sent":10');
    expect(text).toContain('"state":"finished"');
    expect(listeners.size).toBe(0);
  });
});
