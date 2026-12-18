import { HttpStatus } from '@nestjs/common';
import { z } from 'zod';
import { ApiException } from '../http/api-exception';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { InvalidCursorError } from '../rules/rules.service';

/** Contract `Limit` parameter: 1..200, default 50. */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
/** Contract `Cursor` parameter: an opaque string of at most 200 characters. */
const MAX_CURSOR_LENGTH = 200;

/** Query fields every back-office list accepts. */
export const pageQueryShape = {
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).max(MAX_CURSOR_LENGTH).optional(),
};

/** `{ items, nextCursor }` of every back-office list. */
export interface Page<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
}

/** A query pipe: unknown parameters are rejected like unknown body fields (conventions/05). */
export function queryPipe<Schema extends z.ZodType>(schema: Schema): ZodValidationPipe<Schema> {
  return new ZodValidationPipe(schema, 'Query parameters are invalid');
}

/** Opaque keyset cursor: base64url JSON of the last row's sort key. */
export function encodeCursor(key: unknown): string {
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

/** Decodes a cursor made by {@link encodeCursor}; anything else is an {@link InvalidCursorError}. */
export function decodeCursor<Schema extends z.ZodType>(
  schema: Schema,
  cursor: string,
): z.output<Schema> {
  try {
    return schema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new InvalidCursorError();
  }
}

/**
 * Splits `limit + 1` rows into a page and the cursor of its last row (null on the last page).
 * Fetching one extra row tells whether another page exists without a count.
 */
export function pageFrom<Row, Item>(
  rows: readonly Row[],
  limit: number,
  toItem: (row: Row) => Item,
  keyOf: (row: Row) => unknown,
): Page<Item> {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor: rows.length > limit && last !== undefined ? encodeCursor(keyOf(last)) : null,
  };
}

/** Runs a list query; a cursor that does not decode is a 400 on the `cursor` parameter. */
export async function withCursor<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    if (!(error instanceof InvalidCursorError)) throw error;
    throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid cursor', [
      { path: 'cursor', issue: 'Not a cursor returned by this list' },
    ]);
  }
}

/** Microsecond-precision UTC timestamp text, so keyset cursors never lose order to rounding. */
export const MICROSECOND_TIMESTAMP = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
