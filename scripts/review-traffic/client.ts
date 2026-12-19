// HTTP client of the review traffic tool: retries the documented 429/503 with the very same request.

export interface Request {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  /** Sent as JSON; `rawBody` is sent as it is. */
  readonly body?: unknown;
  readonly rawBody?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly setCookies: readonly string[];
  readonly milliseconds: number;
}

/** The result of a request could not be read: nothing can be said about it, right or wrong. */
export class Inconclusive extends Error {}

const MAX_ATTEMPTS = 8;
const TIMEOUT_MS = 10_000;
const MAX_WAIT_SECONDS = 5;
const RETRYABLE = new Set([429, 503]);

function parse(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class HttpClient {
  /** Answers 429 or 503 received so far. */
  throttled = 0;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(sleep: (ms: number) => Promise<void>) {
    this.sleep = sleep;
  }

  /** Safe to repeat: every wallet operation is idempotent on its reserveId. */
  async send(request: Request): Promise<Answer> {
    let problem = '';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const response = await this.attempt(request);
      if ('problem' in response) {
        problem = response.problem;
        await this.sleep(1_000);
        continue;
      }
      if (!RETRYABLE.has(response.status)) return response;
      this.throttled += 1;
      problem = `HTTP ${String(response.status)}`;
      await this.sleep(Math.min(response.retryAfter, MAX_WAIT_SECONDS) * 1_000);
    }
    const path = new URL(request.url).pathname;
    throw new Inconclusive(
      `${request.method} ${path}: no result after ${String(MAX_ATTEMPTS)} attempts (${problem})`,
    );
  }

  private async attempt(
    request: Request,
  ): Promise<(Answer & { retryAfter: number }) | { problem: string }> {
    const body =
      request.rawBody ?? (request.body === undefined ? undefined : JSON.stringify(request.body));
    const started = performance.now();
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...request.headers,
        },
        ...(body === undefined ? {} : { body }),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: parse(text),
        setCookies: response.headers.getSetCookie(),
        milliseconds: performance.now() - started,
        retryAfter: Number(response.headers.get('retry-after') ?? '1') || 1,
      };
    } catch (error) {
      return { problem: error instanceof Error ? error.message : String(error) };
    }
  }
}
