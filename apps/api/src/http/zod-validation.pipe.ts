import { HttpStatus, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiException } from './api-exception';

/**
 * Validates a body (or query, path) against a contract zod schema; failures are 400
 * VALIDATION_FAILED with paths.
 */
export class ZodValidationPipe<Schema extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<Schema>
> {
  constructor(
    private readonly schema: Schema,
    private readonly message = 'Request body is invalid',
  ) {}

  transform(value: unknown): z.output<Schema> {
    const parsed = this.schema.safeParse(value);
    if (parsed.success) return parsed.data;
    const details = parsed.error.issues.flatMap((issue) => {
      const path = issue.path.map(String).join('.');
      // An unknown field is reported at its own path, not at its parent object.
      if (issue.code === 'unrecognized_keys') {
        return issue.keys.map((key) => ({
          path: path ? `${path}.${key}` : key,
          issue: 'Unknown field',
        }));
      }
      return [{ path, issue: issue.message }];
    });
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', this.message, details);
  }
}
