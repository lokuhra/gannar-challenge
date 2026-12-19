// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createSimulationHandlers } from '../features/simulation/handlers';
import { forwardRequest } from '../lib/bff';
import { handleLogin, handleSettle, type PlayerDeps } from '../lib/player/handlers';

// T40 finding S2 (conventions/05): no public route of the web app reads a body above 64 KiB.

const LIMIT = 64 * 1024;
const settings = { apiBaseUrl: 'http://api.test', providerApiKey: 'provider-key-123456' };
const oversized = JSON.stringify({ username: 'a', password: 'x'.repeat(LIMIT) });

function post(body: string): Request {
  return new Request('http://web/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

/** Sent in chunks, so the request declares no content-length. */
function chunked(body: string): Request {
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 8_192) {
        controller.enqueue(bytes.slice(at, at + 8_192));
      }
      controller.close();
    },
  });
  return new Request('http://web/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: stream,
    duplex: 'half',
  } as RequestInit);
}

function deps(fetchImpl: typeof fetch): PlayerDeps {
  return { settings, secret: 'k'.repeat(32), jwtSecret: 'j'.repeat(32), fetchImpl };
}

describe('request body limit of the web app (S2)', () => {
  it.each([
    ['declared', post],
    ['chunked', chunked],
  ])('the BFF relay answers 413 to a %s oversized body and calls nothing', async (_name, make) => {
    const upstream = vi.fn<typeof fetch>();
    const response = await forwardRequest(make(oversized), {
      upstreamPath: '/v1/backoffice/rules',
      auth: 'operator',
      settings,
      fetchImpl: upstream,
    });
    expect(response.status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('the BFF relay forwards a body of exactly the limit, unchanged', async () => {
    const upstream = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    const body = 'é'.repeat(LIMIT / 2);
    await forwardRequest(chunked(body), {
      upstreamPath: '/v1/backoffice/rules',
      auth: 'operator',
      settings,
      fetchImpl: upstream,
    });
    expect(upstream.mock.calls[0]?.[1]?.body).toBe(body);
  });

  it.each([
    ['login', handleLogin],
    ['settle', handleSettle],
  ])('player %s answers 413 and calls nothing', async (_name, handler) => {
    const upstream = vi.fn<typeof fetch>();
    const response = await handler(chunked(oversized), deps(upstream));
    expect(response.status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('the simulator answers 413 and starts nothing', async () => {
    const start = vi.fn();
    const handlers = createSimulationHandlers({
      manager: { start, stop: vi.fn(), status: vi.fn(), subscribe: vi.fn() },
      authenticate: () => Promise.resolve({ username: 'operator', role: 'operator' }),
    });
    const response = await handlers.start(post(oversized));
    expect(response.status).toBe(413);
    expect(start).not.toHaveBeenCalled();
  });
});
