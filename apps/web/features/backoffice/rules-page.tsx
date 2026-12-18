'use client';

import type { RuleSet, RuleSetVersion } from 'contracts';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactElement, type SyntheticEvent } from 'react';
import { Button, Card, CardBody } from 'ui';
import { BackofficeApiError } from './backoffice-api';
import { Loading, QueryError } from './query-state';
import { RuleFields, type FormContext } from './rule-fields';
import { RuleHistory } from './rule-history';
import {
  normalizePath,
  toValues,
  validate,
  type FieldErrors,
  type RuleValues,
} from './rules-model';
import { useActiveRules, useCanEdit, usePublishRules } from './use-backoffice';

const MIN_REASON = 5;

type Outcome = { kind: 'idle' } | { kind: 'saved' } | { kind: 'stale' } | { kind: 'failed' };

function ReasonCard({
  reason,
  onReason,
  isMissing,
  outcome,
  isPending,
  onReload,
}: {
  reason: string;
  onReason: (value: string) => void;
  isMissing: boolean;
  outcome: Outcome;
  isPending: boolean;
  onReload: () => void;
}): ReactElement {
  const t = useTranslations('backoffice.rules');
  const reasonId = useId();
  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="space-y-1">
          <label htmlFor={reasonId} className="block text-sm font-semibold">
            {t('reasonLabel')}
          </label>
          <textarea
            id={reasonId}
            className="gnr-input h-20"
            value={reason}
            maxLength={500}
            aria-invalid={isMissing}
            onChange={(event) => {
              onReason(event.target.value);
            }}
          />
          {isMissing ? (
            <p className="text-sm text-destructive-text">{t('reasonRequired')}</p>
          ) : null}
        </div>
        {outcome.kind === 'stale' ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-destructive-text">
            <span>{t('stale')}</span>
            <Button variant="outline" onClick={onReload}>
              {t('reload')}
            </Button>
          </div>
        ) : null}
        {outcome.kind === 'failed' ? (
          <p role="alert" className="text-destructive-text">
            {t('publishFailed')}
          </p>
        ) : null}
        {outcome.kind === 'saved' ? <p role="status">{t('saved')}</p> : null}
        <Button type="submit" disabled={isPending}>
          {t('save')}
        </Button>
      </CardBody>
    </Card>
  );
}

function fieldErrors(paths: string[], message: string): FieldErrors {
  return Object.fromEntries(paths.map((path) => [path, message]));
}

/** Maps a failed publish to what the form shows: stale banner, or field errors named by the API. */
function describePublishError(
  error: Error,
  values: RuleValues,
  invalid: string,
): { outcome: Outcome; errors: FieldErrors } {
  if (!(error instanceof BackofficeApiError)) return { outcome: { kind: 'failed' }, errors: {} };
  if (error.code === 'RULESET_STALE') return { outcome: { kind: 'stale' }, errors: {} };
  const errors: FieldErrors = {};
  for (const { path, issue } of error.details) {
    const field = normalizePath(path);
    if (field in values) errors[field] = `${invalid}: ${issue}`;
  }
  return { outcome: { kind: 'failed' }, errors };
}

/** Values, per-field errors and the last outcome; editing a field clears its own error. */
function useRuleForm(rules: RuleSet): {
  values: RuleValues;
  setValues: (values: RuleValues) => void;
  errors: FieldErrors;
  setErrors: (errors: FieldErrors) => void;
  outcome: Outcome;
  setOutcome: (outcome: Outcome) => void;
  onChange: (path: string, value: string | boolean) => void;
} {
  const [values, setValues] = useState<RuleValues>(() => toValues(rules));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' });
  const onChange = (path: string, value: string | boolean): void => {
    setValues((current) => ({ ...current, [path]: value }));
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== path)),
    );
    setOutcome({ kind: 'idle' });
  };
  return { values, setValues, errors, setErrors, outcome, setOutcome, onChange };
}

function RulesEditor({
  active,
  onReload,
}: {
  active: RuleSetVersion;
  onReload: () => void;
}): ReactElement {
  const t = useTranslations('backoffice.rules');
  const canEdit = useCanEdit();
  const publish = usePublishRules();
  const [reason, setReason] = useState('');
  const [isReasonMissing, setIsReasonMissing] = useState(false);
  const { values, setValues, errors, setErrors, outcome, setOutcome, onChange } = useRuleForm(
    active.rules,
  );
  const form: FormContext = { values, errors, canEdit, onChange };

  function onPublishError(error: Error): void {
    const result = describePublishError(error, values, t('fieldInvalid'));
    setErrors(result.errors);
    setOutcome(result.outcome);
  }

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const missing = reason.trim().length < MIN_REASON;
    setIsReasonMissing(missing);
    const checked = validate(values, active.rules);
    setErrors('errors' in checked ? fieldErrors(checked.errors, t('fieldInvalid')) : {});
    if (missing || 'errors' in checked) return;
    publish.mutate(
      { baseVersion: active.version, rules: checked.rules, reason: reason.trim() },
      {
        onSuccess: (version) => {
          setValues(toValues(version.rules));
          setReason('');
          setOutcome({ kind: 'saved' });
        },
        onError: onPublishError,
      },
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate={true}>
      <p className="text-sm text-muted-foreground">
        {t('activeVersion', { version: active.version })}
      </p>
      {canEdit ? null : <p>{t('readOnly')}</p>}
      <RuleFields rules={active.rules} form={form} />
      {canEdit ? (
        <ReasonCard
          reason={reason}
          onReason={setReason}
          isMissing={isReasonMissing}
          outcome={outcome}
          isPending={publish.isPending}
          onReload={onReload}
        />
      ) : null}
    </form>
  );
}

/** Rules editor and history. Edit controls exist only for the operator role (deny by default). */
export function RulesPage(): ReactElement {
  const t = useTranslations('backoffice.rules');
  const query = useActiveRules();
  const [epoch, setEpoch] = useState(0);
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-extrabold">{t('title')}</h1>
      {query.isError ? (
        <QueryError
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.isPending ? (
        <Loading />
      ) : (
        <RulesEditor
          key={epoch}
          active={query.data}
          onReload={() => {
            void query.refetch().then(() => {
              setEpoch((current) => current + 1);
            });
          }}
        />
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t('history')}</h2>
        <RuleHistory />
      </section>
    </section>
  );
}
