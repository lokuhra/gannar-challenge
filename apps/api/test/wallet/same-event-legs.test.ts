import type { RuleSet, Selection } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { evaluatePureChecks } from '../../src/wallet/reserve-checks';
import { loadRuleSet, reserveRequest, selection } from './reserve-helpers';

// T47a C2: correlated markets of one event cannot be multiplied as if they were independent.
const db = useTestDatabase();
let rules: RuleSet;
beforeAll(async () => {
  rules = await loadRuleSet(db.pool, 1);
});

const codes = (selections: Selection[]): string[] =>
  evaluatePureChecks(reserveRequest({ playerId: 'p', selections }), rules).reasonCodes;

describe('at most one leg per event', () => {
  it('rejects two markets of one event with SAME_EVENT_LEGS', () => {
    expect(
      codes([selection('E-1', '2.00', { market: 'a' }), selection('E-1', '2.00', { market: 'b' })]),
    ).toEqual(['SAME_EVENT_LEGS']);
  });
  it('keeps DUPLICATE_SELECTION for the same market twice, and accepts different events', () => {
    expect(
      codes([selection('E-1', '2.00', { market: 'a' }), selection('E-1', '2.00', { market: 'a' })]),
    ).toEqual(['DUPLICATE_SELECTION']);
    expect(
      codes([selection('E-1', '2.00', { market: 'a' }), selection('E-2', '2.00', { market: 'a' })]),
    ).toEqual([]);
  });
});
