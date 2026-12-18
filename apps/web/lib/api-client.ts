import type { z } from 'zod';
import type { ServerSettings } from './env';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly body: unknown,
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
    method: 'GET' | 'POST',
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
    if (!response.ok) throw new ApiError(response.status, payload);
    return schema.parse(payload);
  }
  return {
    get: (path, schema, options) => send('GET', path, schema, options),
    post: (path, schema, options) => send('POST', path, schema, options),
  };
}
