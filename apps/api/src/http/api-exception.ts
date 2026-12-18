import { HttpException } from '@nestjs/common';
import type { ApiError, ErrorCode } from 'contracts';

/** One field problem of a 400 (contract Error.details). */
export interface ErrorDetail {
  readonly path: string;
  readonly issue: string;
}

/** An error with a stable contract code; rendered as the contract Error body by the filter. */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: readonly ErrorDetail[],
  ) {
    super(message, status);
  }

  /** Response headers the filter sets with the error (for example `retry-after`). */
  headers: Readonly<Record<string, string>> = {};

  withHeaders(headers: Readonly<Record<string, string>>): this {
    this.headers = headers;
    return this;
  }

  /** The contract Error body for the request `requestId`. */
  toBody(requestId: string): ApiError {
    const body: ApiError = { code: this.code, message: this.message, requestId };
    if (this.details) body.details = [...this.details];
    return body;
  }
}
