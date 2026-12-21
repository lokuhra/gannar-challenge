import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pinoHttp } from 'pino-http';
import { describe, expect, it } from 'vitest';
import { httpLogOptions } from '../../src/observability/http-log';

// T173: every line of a request carries the request bindings, so they stay small and hold no header.
async function logLines(): Promise<Record<string, unknown>[]> {
  const lines: Record<string, unknown>[] = [];
  const middleware = pinoHttp(httpLogOptions('info'), {
    write: (line: string) => {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    },
  });
  const server = createServer((request, response) => {
    middleware(request, response);
    request.log.info({ reserveId: 'R-1', message: 'decision' });
    response.setHeader('set-cookie', 'session=secret');
    response.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await fetch(`http://127.0.0.1:${String(port)}/v1/wallet/reserve`, {
    method: 'POST',
    headers: { 'x-provider-key': 'do-not-log', cookie: 'c=do-not-log' },
  });
  await new Promise((resolve) => server.close(resolve));
  return lines;
}

describe('HTTP log lines', () => {
  it('name the request and its outcome without any header', async () => {
    const [decision, completed] = await logLines();
    const request = { method: 'POST', url: '/v1/wallet/reserve', remoteAddress: '127.0.0.1' };

    expect(decision?.['req']).toMatchObject(request);
    expect(completed?.['req']).toMatchObject(request);
    expect(completed?.['res']).toEqual({ statusCode: 200 });
    expect(completed).toHaveProperty('responseTime');
    expect(JSON.stringify([decision, completed])).not.toMatch(/headers|do-not-log|secret/);
  });
});
