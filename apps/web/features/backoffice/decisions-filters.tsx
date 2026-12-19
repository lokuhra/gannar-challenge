'use client';

import { DECISIONS, REASON_CODES } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ChangeEvent, ReactElement, ReactNode } from 'react';
import { Input } from 'ui';
import type { DecisionDraft } from './decisions-draft';
import { LocalDateTimeInput } from './local-datetime-input';
import { SelectField } from './select-field';

function Labelled({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="space-y-1">
      <span className="block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

function DateField({
  label,
  field,
  draft,
  onChange,
}: {
  label: string;
  field: 'from' | 'to';
  draft: DecisionDraft;
  onChange: (patch: Partial<DecisionDraft>) => void;
}): ReactElement {
  return (
    <Labelled label={label}>
      <LocalDateTimeInput
        value={draft[field]}
        onChange={(value) => {
          onChange({ [field]: value });
        }}
      />
    </Labelled>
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
    (key: 'playerId') =>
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
      <DateField
        label={t('backoffice.decisions.from')}
        field="from"
        draft={draft}
        onChange={onChange}
      />
      <DateField
        label={t('backoffice.decisions.to')}
        field="to"
        draft={draft}
        onChange={onChange}
      />
    </div>
  );
}
