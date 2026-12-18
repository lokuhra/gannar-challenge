import type { Decision, ReasonCode } from 'contracts';
import type { DecisionFilters } from './backoffice-api';

/** What the operator typed or picked; `toFilters` turns it into the API query. */
export interface DecisionDraft {
  decision: Decision | '';
  reasonCode: ReasonCode | '';
  playerId: string;
  from: string;
  to: string;
}

export const EMPTY_DRAFT: DecisionDraft = {
  decision: '',
  reasonCode: '',
  playerId: '',
  from: '',
  to: '',
};

/** `datetime-local` value to the ISO instant the API filters on; invalid input is ignored. */
function toIso(local: string): string | undefined {
  if (local === '') return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function toFilters(draft: DecisionDraft): DecisionFilters {
  return {
    decision: draft.decision || undefined,
    reasonCode: draft.reasonCode || undefined,
    playerId: draft.playerId.trim() || undefined,
    from: toIso(draft.from),
    to: toIso(draft.to),
  };
}
