import { describe, expect, it } from 'vitest';
import { inlined } from '../../src/risk/risk.repository';
import { useTestDatabase } from '../db/test-database';

const db = useTestDatabase();

// The risk update sends some statements with the values written into the text (D178).
describe('values written into the risk statements', () => {
  it.each(["o'brien", 'back\\slash', "'; DROP TABLE player_risk; --", '$1 $2', ''])(
    'reach PostgreSQL unchanged: %j',
    async (value) => {
      const client = await db.pool.connect();
      try {
        const { rows } = await client.query<{ first: string; second: string }>(
          inlined(client, 'SELECT $1::text AS first, $2::text AS second', [value, 'next']),
        );
        expect(rows).toEqual([{ first: value, second: 'next' }]);
      } finally {
        client.release();
      }
    },
  );
});
