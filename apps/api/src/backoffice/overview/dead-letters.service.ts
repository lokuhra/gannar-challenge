import { DateTimeSchema, type ParkedEvent } from 'contracts';
import { z } from 'zod';
import { decodeCursor, pageFrom, type Page } from '../paging';
import type {
  DeadLetterCursor,
  DeadLetterRow,
  DeadLettersRepository,
} from './dead-letters.repository';

export interface DeadLetterQuery {
  readonly limit: number;
  readonly cursor?: string | undefined;
}

const CursorSchema = z.strictObject({
  createdAt: DateTimeSchema,
  deadLetterId: z.string().regex(/^\d{1,19}$/),
});

function toParkedEvent(row: DeadLetterRow): ParkedEvent {
  return {
    reserveId: row.reserve_id,
    operation: row.operation,
    payload: row.payload,
    parkedAt: row.received_at.toISOString(),
    deadLetteredAt: row.created_at.toISOString(),
  };
}

const cursorOf = (row: DeadLetterRow): DeadLetterCursor => ({
  createdAt: row.created_at_us,
  deadLetterId: row.dead_letter_id,
});

/**
 * Parked events that could not be applied (spec 003: reserve rejected, or still parked after
 * 24 h), newest first, for the back office.
 */
export class DeadLettersService {
  constructor(private readonly repository: DeadLettersRepository) {}

  async list(query: DeadLetterQuery): Promise<Page<ParkedEvent>> {
    const cursor =
      query.cursor === undefined ? undefined : decodeCursor(CursorSchema, query.cursor);
    const rows = await this.repository.list(query.limit + 1, cursor);
    return pageFrom(rows, query.limit, toParkedEvent, cursorOf);
  }
}
