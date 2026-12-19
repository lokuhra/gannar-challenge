import { HttpStatus, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiException } from './api-exception';

/**
 * A NUL or a lone UTF-16 surrogate: valid JSON, but PostgreSQL cannot store it in `text` or `jsonb`, so
 * it would fail inside a query as a 500 (T116).
 */
const UNSTORABLE = /[\0\p{Surrogate}]/u;

/** Paths of the strings of a parsed value that the database cannot store. */
function unstorablePaths(value: unknown, path: readonly string[] = []): string[] {
  if (typeof value === 'string') return UNSTORABLE.test(value) ? [path.join('.')] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => unstorablePaths(item, [...path, key]));
}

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
    const details = parsed.success
      ? unstorablePaths(parsed.data).map((path) => ({ path, issue: 'Invalid characters' }))
      : parsed.error.issues.flatMap((issue) => {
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
    if (parsed.success && details.length === 0) return parsed.data;
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', this.message, details);
  }
}
