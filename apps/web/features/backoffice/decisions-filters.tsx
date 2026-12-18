'use client';

import { DECISIONS, REASON_CODES, type Decision, type ReasonCode } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ChangeEvent, ReactElement, ReactNode } from 'react';
import { Input } from 'ui';
import type { DecisionFilters } from './backoffice-api';
import { SelectField } from './select-field';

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

function Labelled({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="space-y-1">
      <span className="block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function DecisionFiltersBar({
  draft,
  onChange,
}: {
  draft: DecisionDraft;
  onChange: (patch: Partial<DecisionDraft>) => void;
}): ReactElement {
  const t = useTranslations();
  const text =
    (key: 'playerId' | 'from' | 'to') =>
    (event: ChangeEvent<HTMLInputElement>): void => {
      onChange({ [key]: event.target.value });
    };
  return (
    <div
      role="group"
      aria-label={t('backoffice.decisions.filters')}
      className="flex flex-wrap items-end gap-3"
    >
      <SelectField
        label={t('backoffice.decisions.decision')}
        value={draft.decision}
        options={[
          { value: '', label: t('backoffice.decisions.allDecisions') },
          ...DECISIONS.map((value) => ({ value, label: t(`decision.${value}`) })),
        ]}
        onChange={(decision) => {
          onChange({ decision });
        }}
      />
      <SelectField
        label={t('backoffice.decisions.reasonCode')}
        value={draft.reasonCode}
        options={[
          { value: '', label: t('backoffice.decisions.allReasons') },
          ...REASON_CODES.map((value) => ({ value, label: t(`reason.${value}`) })),
        ]}
        onChange={(reasonCode) => {
          onChange({ reasonCode });
        }}
      />
      <Labelled label={t('backoffice.decisions.filterPlayer')}>
        <Input value={draft.playerId} maxLength={64} onChange={text('playerId')} />
      </Labelled>
      <Labelled label={t('backoffice.decisions.from')}>
        <Input type="datetime-local" value={draft.from} onChange={text('from')} />
      </Labelled>
      <Labelled label={t('backoffice.decisions.to')}>
        <Input type="datetime-local" value={draft.to} onChange={text('to')} />
      </Labelled>
    </div>
  );
}
