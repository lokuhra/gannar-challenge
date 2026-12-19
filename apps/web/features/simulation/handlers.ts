import type { Operator } from 'contracts';
import { readLimitedJson } from '../../lib/request-body';
import { crossSiteResponse, isCrossSiteRequest } from '../../lib/same-origin';
import { StartSimulationSchema } from './limits';
import {
  SimulationBusyError,
  SimulationCooldownError,
  type SimulationManager,
  type SimulationStatus,
} from './manager';

type Manager = Pick<SimulationManager, 'start' | 'stop' | 'status' | 'subscribe'>;
type Handler = (request: Request) => Promise<Response>;

export interface SimulationHandlerDeps {
  manager: Manager;
  /** The operator behind the request's session cookie, or null. The API is the authority. */
  authenticate: (request: Request) => Promise<Operator | null>;
}

const HTTP = {
  ok: 200,
  accepted: 202,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  conflict: 409,
  tooMany: 429,
};

/** Same error body as the API (`Error` schema of the contract), so the browser parses one shape. */
function problem(
  request: Request,
  status: number,
  code: string,
  details?: { path: string; issue: string }[],
): Response {
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
  return Response.json(
    { code, message: code, requestId, ...(details ? { details } : {}) },
    { status },
  );
}

function isTerminal(status: SimulationStatus): boolean {
  return status.state !== 'running' && status.state !== 'stopping';
}

/** Deny by default: a cross-site write is 403 (D913), no session is 401, any role but operator is 403 for writes. */
async function guard(
  deps: SimulationHandlerDeps,
  request: Request,
  needsOperator: boolean,
): Promise<Response | null> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const user = await deps.authenticate(request);
  if (user === null) return problem(request, HTTP.unauthorized, 'UNAUTHORIZED');
  if (needsOperator && user.role !== 'operator')
    return problem(request, HTTP.forbidden, 'FORBIDDEN');
  return null;
}

async function startRun(manager: Manager, request: Request): Promise<Response> {
  const body = await readLimitedJson(request);
  if (body.response) return body.response;
  const parsed = StartSimulationSchema.safeParse(body.value);
  if (!parsed.success) {
    return problem(
      request,
      HTTP.badRequest,
      'VALIDATION_FAILED',
      parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), issue: issue.message })),
    );
  }
  try {
    return Response.json(manager.start(parsed.data), { status: HTTP.accepted });
  } catch (error) {
    if (error instanceof SimulationBusyError)
      return problem(request, HTTP.conflict, 'INVALID_STATE');
    if (error instanceof SimulationCooldownError) {
      const response = problem(request, HTTP.tooMany, 'RATE_LIMITED');
      response.headers.set('retry-after', String(error.retryAfterSeconds));
      return response;
    }
    throw error;
  }
}

/** SSE body: the current status, then every change, closing after the final (non-live) one. */
function progressStream(manager: Manager): Response {
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (status: SimulationStatus): void => {
        controller.enqueue(encoder.encode(`event: progress\ndata: ${JSON.stringify(status)}\n\n`));
        if (isTerminal(status)) {
          unsubscribe?.();
          controller.close();
        }
      };
      const initial = manager.status();
      if (isTerminal(initial)) {
        send(initial);
        return;
      }
      unsubscribe = manager.subscribe(send);
      send(initial);
    },
    cancel() {
      unsubscribe?.();
    },
  });
  return new Response(body, {
    status: HTTP.ok,
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    },
  });
}

/** Route logic of the simulation control, free of Next types so it is testable with plain Requests. */
export function createSimulationHandlers(deps: SimulationHandlerDeps): {
  start: Handler;
  stop: Handler;
  status: Handler;
  stream: Handler;
} {
  const { manager } = deps;
  return {
    start: async (request) =>
      (await guard(deps, request, true)) ?? (await startRun(manager, request)),
    stop: async (request) =>
      (await guard(deps, request, true)) ?? Response.json(manager.stop(), { status: HTTP.ok }),
    status: async (request) =>
      (await guard(deps, request, false)) ?? Response.json(manager.status(), { status: HTTP.ok }),
    stream: async (request) => (await guard(deps, request, false)) ?? progressStream(manager),
  };
}
