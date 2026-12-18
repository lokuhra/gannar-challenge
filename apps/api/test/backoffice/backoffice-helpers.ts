import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorSchema, type ApiError } from 'contracts';
import { expect } from 'vitest';

/** Demo accounts seeded by migration for the reviewer login (D903). */
export const DEMO_OPERATOR = { username: 'operator', password: 'operator-demo' } as const;
export const DEMO_VIEWER = { username: 'viewer', password: 'viewer-demo' } as const;

export const SESSION_COOKIE = '__Host-bo_session';

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string | string[] | number | undefined>;
}

export interface CallOptions {
  readonly cookie?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

/** One request to the API under test; `cookie` is the full `name=value` pair. */
export async function call(
  app: NestFastifyApplication,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  options: CallOptions = {},
): Promise<Answer> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  const response = await app.inject({
    method,
    url,
    headers,
    ...(options.body === undefined ? {} : { payload: JSON.stringify(options.body) }),
  });
  const text = response.body;
  return {
    status: response.statusCode,
    body: text.length > 0 ? (JSON.parse(text) as unknown) : undefined,
    headers: response.headers,
  };
}

/** The `Set-Cookie` header of an answer, as one string (the API sets at most one). */
export function setCookieOf(answer: Answer): string {
  const header = answer.headers['set-cookie'];
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string') throw new Error('no Set-Cookie header');
  return value;
}

/** `name=value` of the session cookie in a `Set-Cookie` header. */
export function sessionPairOf(answer: Answer): string {
  const pair = setCookieOf(answer).split(';')[0] ?? '';
  if (!pair.startsWith(`${SESSION_COOKIE}=`)) throw new Error(`unexpected cookie ${pair}`);
  return pair;
}

/** Logs in and returns the session cookie pair to send back. */
export async function login(
  app: NestFastifyApplication,
  account: { readonly username: string; readonly password: string },
): Promise<string> {
  const answer = await call(app, 'POST', '/v1/backoffice/auth/login', { body: account });
  expect(answer.status).toBe(200);
  return sessionPairOf(answer);
}

/** Asserts a contract Error body with `code` and returns it. */
export function expectError(answer: Answer, status: number, code: ApiError['code']): ApiError {
  expect(answer.status).toBe(status);
  const error = ErrorSchema.parse(answer.body);
  expect(error.code).toBe(code);
  return error;
}
