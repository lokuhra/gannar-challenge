import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ErrorCode } from 'contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiException } from './api-exception';
import { isDatabaseUnavailable } from './database-unavailable';

/** Seconds providers wait before retrying while the database is unreachable. */
const RETRY_AFTER_SECONDS = '1';

/** Generic HTTP statuses (route not found, bad body...) mapped to stable contract codes. */
const CODE_BY_STATUS: ReadonlyMap<number, ErrorCode> = new Map<number, ErrorCode>([
  [HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED'],
  [HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED'],
  [HttpStatus.FORBIDDEN, 'FORBIDDEN'],
  [HttpStatus.NOT_FOUND, 'NOT_FOUND'],
  [HttpStatus.PAYLOAD_TOO_LARGE, 'VALIDATION_FAILED'],
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'VALIDATION_FAILED'],
  [HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED'],
]);

/**
 * Renders every error as the contract Error body (`code`, `message`, `requestId`). Database connection failures
 * become 503 OVERLOADED with Retry-After (T15a); other unexpected errors become 500 INTERNAL without internals in the body (conventions/05); other framework
 * HttpExceptions (e.g. readiness 503) keep their own body.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    if (exception instanceof ApiException) {
      void reply
        .headers(exception.headers)
        .status(exception.getStatus())
        .send(exception.toBody(request.id));
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = CODE_BY_STATUS.get(status);
      const body = code
        ? { code, message: exception.message, requestId: request.id }
        : exception.getResponse();
      void reply.status(status).send(body);
      return;
    }
    if (isDatabaseUnavailable(exception)) {
      this.logger.warn({ err: exception, requestId: request.id }, 'database unavailable');
      void reply
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .header('retry-after', RETRY_AFTER_SECONDS)
        .send({
          code: 'OVERLOADED',
          message: 'Service temporarily unavailable, retry shortly',
          requestId: request.id,
        });
      return;
    }
    this.logger.error({ err: exception, requestId: request.id }, 'unhandled error');
    void reply
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .send({ code: 'INTERNAL', message: 'Internal error', requestId: request.id });
  }
}
