import type { ErrorCode } from 'contracts';

/** An error in the contract shape (`ErrorSchema`), produced by the BFF itself. */
export function errorResponse(
  status: number,
  code: ErrorCode,
  message: string,
  headers?: HeadersInit,
): Response {
  return Response.json(
    { code, message, requestId: crypto.randomUUID() },
    { status, ...(headers === undefined ? {} : { headers }) },
  );
}
