import type { z } from 'zod';
import type { ServerSettings } from './env';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly body: unknown,
    /** The `Retry-After` header of a 429, in seconds. */
    readonly retryAfter: string | null = null,
  ) {
    super(`API answered ${String(status)}`);
  }
}

export type ApiAuth = { kind: 'provider' } | { kind: 'operator'; cookie: string };

export interface RequestOptions {
  auth?: ApiAuth;
  body?: unknown;
}

export interface ApiClient {
  get<S extends z.ZodType>(path: string, schema: S, options?: RequestOptions): Promise<z.infer<S>>;
  post<S extends z.ZodType>(path: string, schema: S, options?: RequestOptions): Promise<z.infer<S>>;
  /** A call that answers 204 with no body. */
  delete(path: string, options?: RequestOptions): Promise<void>;
  /** A PUT with a JSON body that answers 204 with no body. */
  put(path: string, options?: RequestOptions): Promise<void>;
}

/** Applies the credential for the call kind: provider key or the operator's cookie, never both. */
export function buildAuthHeaders(settings: ServerSettings, auth: ApiAuth | undefined): Headers {
  const headers = new Headers();
  if (auth?.kind === 'provider') headers.set('x-provider-key', settings.providerApiKey);
  if (auth?.kind === 'operator') headers.set('cookie', auth.cookie);
  return headers;
}

/**
 * Server-only typed client for the API. Every response is parsed with the schema of
 * `packages/contracts`, so a contract drift fails loudly here and not in a component.
 */
export function createApiClient(
  settings: ServerSettings,
  fetchImpl: typeof fetch = fetch,
): ApiClient {
  async function send<S extends z.ZodType>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    schema: S,
    options: RequestOptions = {},
  ): Promise<z.infer<S>> {
    const headers = buildAuthHeaders(settings, options.auth);
    headers.set('accept', 'application/json');
    const init: RequestInit = { method, headers, cache: 'no-store' };
    if (options.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(options.body);
    }
    const response = await fetchImpl(`${settings.apiBaseUrl}${path}`, init);
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(response.status, payload, response.headers.get('retry-after'));
    return schema.parse(payload);
  }
  async function sendEmpty(
    method: 'PUT' | 'DELETE',
    path: string,
    options: RequestOptions = {},
  ): Promise<void> {
    const headers = buildAuthHeaders(settings, options.auth);
    const init: RequestInit = { method, headers, cache: 'no-store' };
    if (options.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(options.body);
    }
    const response = await fetchImpl(`${settings.apiBaseUrl}${path}`, init);
    if (!response.ok)
      throw new ApiError(
        response.status,
        await response.json().catch(() => null),
        response.headers.get('retry-after'),
      );
  }
  return {
    delete: (path, options) => sendEmpty('DELETE', path, options),
    put: (path, options) => sendEmpty('PUT', path, options),
    get: (path, schema, options) => send('GET', path, schema, options),
    post: (path, schema, options) => send('POST', path, schema, options),
  };
}
