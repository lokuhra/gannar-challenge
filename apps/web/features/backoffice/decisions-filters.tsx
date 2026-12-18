'use client';

import { DECISIONS, REASON_CODES } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ChangeEvent, ReactElement, ReactNode } from 'react';
import { Input } from 'ui';
import type { DecisionDraft } from './decisions-draft';
import { SelectField } from './select-field';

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
