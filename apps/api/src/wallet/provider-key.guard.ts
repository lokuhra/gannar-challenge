import {
  HttpStatus,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { ApiException } from '../http/api-exception';

const PROVIDER_KEY_HEADER = 'x-provider-key';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Authenticates the betting provider by `X-Provider-Key` (spec 003, conventions/05). Both keys are
 * hashed first so the comparison is constant-time over equal-length buffers and leaks neither the
 * key nor its length. Deny by default: without a configured key every request is rejected.
 */
@Injectable()
export class ProviderKeyGuard implements CanActivate {
  private readonly expectedDigest: Buffer | null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.expectedDigest = config.providerApiKey === null ? null : sha256(config.providerApiKey);
  }

  canActivate(context: ExecutionContext): boolean {
    const provided = context.switchToHttp().getRequest<FastifyRequest>().headers[
      PROVIDER_KEY_HEADER
    ];
    const isValid =
      this.expectedDigest !== null &&
      typeof provided === 'string' &&
      timingSafeEqual(sha256(provided), this.expectedDigest);
    if (!isValid) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Missing or invalid provider key',
      );
    }
    return true;
  }
}
