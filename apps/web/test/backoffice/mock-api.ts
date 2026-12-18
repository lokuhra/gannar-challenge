import { bodyRegistry } from 'contracts';
import { vi } from 'vitest';

/**
 * Stand-in for the BFF: answers `fetch('/api/backoffice/...')` with canned bodies. Every body is
 * parsed with the contract schema of the operation first (`bodyRegistry`), so a fixture that drifts
 * from `contracts/openapi.yaml` fails the test instead of silently passing.
 */
export interface RecordedCall {
  method: string;
  path: string;
  search: URLSearchParams;
  body: unknown;
}

type Handler = (call: RecordedCall) => Response;

export function ok(operationId: string, body: unknown, status = 200): Response {
  const schema = bodyRegistry[`${operationId}.${String(status)}`];
  if (!schema) throw new Error(`No contract body for ${operationId}.${String(status)}`);
  return Response.json(schema.parse(body), { status });
}

export function failure(
  operationId: string,
  status: number,
  code: string,
  details?: { path: string; issue: string }[],
): Response {
  const schema = bodyRegistry[`${operationId}.${String(status)}`];
  if (!schema) throw new Error(`No contract error body for ${operationId}.${String(status)}`);
  const body = { code, message: code, requestId: 'req-1', ...(details ? { details } : {}) };
  return Response.json(schema.parse(body), { status });
}

export interface MockApi {
  calls: RecordedCall[];
  callsTo: (method: string, path: string) => RecordedCall[];
}

/** Routes are keyed `"METHOD /path"` relative to `/api/backoffice`. Unrouted calls fail the test. */
export function mockBackoffice(routes: Record<string, Handler>): MockApi {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw, 'http://localhost');
      const method = init?.method ?? 'GET';
      const path = url.pathname.replace('/api/backoffice', '');
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      const recorded: RecordedCall = { method, path, search: url.searchParams, body };
      calls.push(recorded);
      const handler = routes[`${method} ${path}`];
      if (!handler) return Promise.reject(new Error(`Unrouted call: ${method} ${path}`));
      return Promise.resolve(handler(recorded));
    }),
  );
  return {
    calls,
    callsTo: (method, path) => calls.filter((call) => call.method === method && call.path === path),
  };
}
