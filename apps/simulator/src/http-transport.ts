import { Pool, request } from 'undici';
import type { HttpRequest, HttpResponse, Transport } from './transport';

export interface HttpTransportOptions {
  baseUrl: string;
  providerKey: string;
  /** Sockets kept to the API. */
  connections?: number;
  timeoutMs?: number;
}

const PROVIDER_PATHS = ['/v1/wallet/', '/v1/demo/'];

function flatten(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined)
      flat[name.toLowerCase()] = Array.isArray(value) ? (value[0] ?? '') : value;
  }
  return flat;
}

function parseBody(text: string): unknown {
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { code: 'INVALID_JSON', message: text.slice(0, 200) };
  }
}

/** undici-backed transport. The provider key is only sent to the provider and demo routes. */
export function createHttpTransport(options: HttpTransportOptions): {
  transport: Transport;
  close: () => Promise<void>;
} {
  const pool = new Pool(options.baseUrl, { connections: options.connections ?? 64 });
  const timeout = options.timeoutMs ?? 15_000;
  const transport: Transport = async (req: HttpRequest): Promise<HttpResponse> => {
    const headers: Record<string, string> = { accept: 'application/json', ...req.headers };
    if (req.body !== undefined) headers['content-type'] = 'application/json';
    if (PROVIDER_PATHS.some((prefix) => req.path.startsWith(prefix))) {
      headers['x-provider-key'] = options.providerKey;
    }
    try {
      const response = await request(req.path, {
        dispatcher: pool,
        method: req.method,
        headers,
        ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
        headersTimeout: timeout,
        bodyTimeout: timeout,
      });
      const text = await response.body.text();
      return {
        status: response.statusCode,
        headers: flatten(response.headers),
        body: parseBody(text),
      };
    } catch (error) {
      return { status: 0, headers: {}, body: { code: 'NETWORK', message: String(error) } };
    }
  };
  return { transport, close: () => pool.close() };
}
