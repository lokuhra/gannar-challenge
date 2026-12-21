import type { Options } from 'pino-http';
import type { AppConfig } from '../config/app-config';

interface SerializedRequest {
  readonly id: unknown;
  readonly method: string;
  readonly url: string;
  readonly remoteAddress?: string;
}

/**
 * HTTP logging options. pino-http puts the request on every line logged while serving it, so the
 * request and response are reduced to what explains them. No header is logged, which also keeps the
 * provider key and the cookies out (conventions/05).
 */
export function httpLogOptions(level: AppConfig['logLevel']): Options {
  return {
    level,
    // Probes would drown the decision logs (conventions/06).
    autoLogging: { ignore: (request) => request.url === '/health' || request.url === '/ready' },
    serializers: {
      req: ({ id, method, url, remoteAddress }: SerializedRequest) => ({
        id,
        method,
        url,
        remoteAddress,
      }),
      res: ({ statusCode }: { statusCode: number }) => ({ statusCode }),
    },
  };
}
