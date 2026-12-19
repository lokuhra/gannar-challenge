import { buildAuthHeaders } from './api-client';
import { OPERATOR_SESSION_COOKIE } from './constants';
import type { ServerSettings } from './env';
import { bodyTooLarge, readLimitedText } from './request-body';

export interface ForwardOptions {
  upstreamPath: string;
  auth: 'operator' | 'provider';
  settings: ServerSettings;
  fetchImpl?: typeof fetch;
}

/** Response headers the browser may receive; anything else (e.g. provider key echoes) is dropped. */
const RESPONSE_HEADERS = ['content-type', 'cache-control', 'set-cookie', 'retry-after'];

export function operatorCookie(request: Request): string {
  const cookies = (request.headers.get('cookie') ?? '').split(';').map((part) => part.trim());
  return cookies.find((part) => part.startsWith(`${OPERATOR_SESSION_COOKIE}=`)) ?? '';
}

function sanitizeResponse(upstream: Response): Response {
  const headers = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

/**
 * BFF hop: the browser talks to the Next server, which adds the credential (provider key or the
 * operator session cookie, never both) and relays the answer. The provider key never leaves here.
 */
export async function forwardRequest(request: Request, options: ForwardOptions): Promise<Response> {
  const { upstreamPath, auth, settings, fetchImpl = fetch } = options;
  const search = new URL(request.url).search;
  const headers = buildAuthHeaders(
    settings,
    auth === 'provider'
      ? { kind: 'provider' }
      : { kind: 'operator', cookie: operatorCookie(request) },
  );
  if (!headers.get('cookie')) headers.delete('cookie');
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  // Next fills X-Forwarded-For with the socket peer when no proxy sent one; the API trusts it only from
  // its configured internal proxies and keys the login rate limit on the first (client) address (D112).
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) headers.set('x-forwarded-for', forwardedFor);
  const requestId = request.headers.get('x-request-id');
  if (requestId) headers.set('x-request-id', requestId);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const init: RequestInit = { method: request.method, headers, cache: 'no-store' };
  if (hasBody) {
    const body = await readLimitedText(request);
    if (body === null) return bodyTooLarge();
    init.body = body;
  }
  try {
    const upstream = await fetchImpl(`${settings.apiBaseUrl}${upstreamPath}${search}`, init);
    return sanitizeResponse(upstream);
  } catch {
    return new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    });
  }
}
