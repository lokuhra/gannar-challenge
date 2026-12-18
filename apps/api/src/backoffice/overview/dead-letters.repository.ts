import type { OperationKind } from 'contracts';
import type { Pool } from 'pg';
import { MICROSECOND_TIMESTAMP } from '../paging';

/** Keyset position in "newest first" order. */
export interface DeadLetterCursor {
  readonly createdAt: string;
  readonly deadLetterId: string;
}

export interface DeadLetterRow {
  readonly dead_letter_id: string;
  readonly operation: OperationKind;
  readonly reserve_id: string;
  readonly payload: Record<string, unknown>;
  readonly received_at: Date;
  readonly created_at: Date;
  readonly created_at_us: string;
}

/** Newest first; `dead_letters_created_idx`. */
const LIST_SQL = `
  SELECT dead_letter_id::text AS dead_letter_id, operation, reserve_id, payload, received_at, created_at,
         to_char(created_at AT TIME ZONE 'UTC', ${MICROSECOND_TIMESTAMP}) AS created_at_us
  FROM dead_letters
  WHERE $1::timestamptz IS NULL OR (created_at, dead_letter_id) < ($1::timestamptz, $2::bigint)
  ORDER BY created_at DESC, dead_letter_id DESC
  LIMIT $3`;

/** Reads of `dead_letters` (spec 003: parked events that will never be applied). */
export class DeadLettersRepository {
  constructor(private readonly pool: Pool) {}

  async list(limit: number, cursor?: DeadLetterCursor): Promise<DeadLetterRow[]> {
    const { rows } = await this.pool.query<DeadLetterRow>(LIST_SQL, [
      cursor?.createdAt ?? null,
      cursor?.deadLetterId ?? null,
      limit,
    ]);
    return rows;
  }
}
