'use client';

import { SIGNAL_CODES, type RuleSet } from 'contracts';
import { useTranslations } from 'next-intl';
import { useId, type ReactElement, type ReactNode } from 'react';
import { Input } from 'ui';
import { LIMIT_KEYS, type FieldErrors, type RuleValues } from './rules-model';

export interface FormContext {
  values: RuleValues;
  errors: FieldErrors;
  canEdit: boolean;
  onChange: (path: string, value: string | boolean) => void;
}

const LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const;

function Toggle({
  path,
  label,
  checked,
  form,
}: {
  path: string;
  label: string;
  checked: boolean;
  form: FormContext;
}): ReactElement {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          form.onChange(path, event.target.checked);
        }}
      />
      {label}
    </label>
  );
}

function Field({
  path,
  label,
  form,
  placeholder,
}: {
  path: string;
  label: string;
  form: FormContext;
  placeholder?: string;
}): ReactElement {
  const t = useTranslations();
  const id = useId();
  const value = form.values[path] ?? '';
  const error = form.errors[path];
  if (!form.canEdit) {
    const shown = typeof value === 'boolean' ? t(value ? 'common.yes' : 'common.no') : value || '-';
    return (
      <div>
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="font-semibold">{shown}</dd>
      </div>
    );
  }
  if (typeof value === 'boolean') {
    return <Toggle path={path} label={label} checked={value} form={form} />;
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <Input
        id={id}
        inputMode="decimal"
        placeholder={placeholder}
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => {
          form.onChange(path, event.target.value);
        }}
      />
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-sm text-destructive-text">
          {error}
        </p>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Fields({ children, canEdit }: { children: ReactNode; canEdit: boolean }): ReactElement {
  return canEdit ? (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
  ) : (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</dl>
  );
}

function Group({
  legend,
  children,
  canEdit,
}: {
  legend: string;
  children: ReactNode;
  canEdit: boolean;
}): ReactElement {
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-bold">{legend}</legend>
      <Fields canEdit={canEdit}>{children}</Fields>
    </fieldset>
  );
}

function LimitsSection({ form }: { form: FormContext }): ReactElement {
  const t = useTranslations('backoffice.rules');
  return (
    <Section title={t('limits')}>
      <div className="grid gap-3 lg:grid-cols-2">
        {LIMIT_KEYS.map((key) => (
          <Group key={key} legend={t(`limit.${key}`)} canEdit={form.canEdit}>
            <Field path={`limits.${key}.base`} label={t('base')} form={form} />
            <Field
              path={`limits.${key}.live`}
              label={t('live')}
              form={form}
              placeholder={t('liveEmpty')}
            />
          </Group>
        ))}
      </div>
    </Section>
  );
}

function LevelsSection({ form }: { form: FormContext }): ReactElement {
  const t = useTranslations();
  return (
    <>
      <Section title={t('backoffice.rules.multipliers')}>
        <Fields canEdit={form.canEdit}>
          {LEVELS.map((level) => (
            <Field
              key={level}
              path={`levelMultipliers.${level}`}
              label={t('backoffice.rules.levelMultiplier', { level: t(`riskLevel.${level}`) })}
              form={form}
            />
          ))}
        </Fields>
      </Section>
      <Section title={t('backoffice.rules.thresholds')}>
        <Fields canEdit={form.canEdit}>
          {[...LEVELS.slice(1), 'BLOCKED' as const].map((level) => (
            <Field
              key={level}
              path={`levelThresholds.${level}`}
              label={t('backoffice.rules.levelThreshold', { level: t(`riskLevel.${level}`) })}
              form={form}
            />
          ))}
        </Fields>
      </Section>
    </>
  );
}

function SignalGroup({
  code,
  rules,
  form,
}: {
  code: (typeof SIGNAL_CODES)[number];
  rules: RuleSet;
  form: FormContext;
}): ReactElement {
  const t = useTranslations();
  const signal = rules.signals[code];
  const tier = (index: number, key: 'tierThreshold' | 'tierPoints'): string =>
    `${t('backoffice.rules.tier', { index: index + 1 })}: ${t(`backoffice.rules.${key}`)}`;
  return (
    <Group legend={t(`signal.${code}`)} canEdit={form.canEdit}>
      <Field path={`signals.${code}.isEnabled`} label={t('backoffice.rules.enabled')} form={form} />
      {signal.minSample === undefined ? null : (
        <Field
          path={`signals.${code}.minSample`}
          label={t('backoffice.rules.minSample')}
          form={form}
        />
      )}
      {signal.windowSeconds === undefined ? null : (
        <Field
          path={`signals.${code}.windowSeconds`}
          label={t('backoffice.rules.windowSeconds')}
          form={form}
        />
      )}
      {signal.tiers.map((_tier, index) => (
        // The tiers are a fixed-length ordered list edited in place: the position is their identity
        // (it is also the form path), so the index is the only stable key. See D915.
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key
        <div key={index} className="contents">
          <Field
            path={`signals.${code}.tiers.${String(index)}.threshold`}
            label={tier(index, 'tierThreshold')}
            form={form}
          />
          <Field
            path={`signals.${code}.tiers.${String(index)}.points`}
            label={tier(index, 'tierPoints')}
            form={form}
          />
        </div>
      ))}
    </Group>
  );
}

/** The whole rule set as a form: one control per leaf of the `RuleSet` schema (read-only text for viewers). */
export function RuleFields({ rules, form }: { rules: RuleSet; form: FormContext }): ReactElement {
  const t = useTranslations('backoffice.rules');
  return (
    <div className="space-y-6">
      <LimitsSection form={form} />
      <LevelsSection form={form} />
      <Section title={t('signals')}>
        <div className="grid gap-3 lg:grid-cols-2">
          {SIGNAL_CODES.map((code) => (
            <SignalGroup key={code} code={code} rules={rules} form={form} />
          ))}
        </div>
      </Section>
      <Section title={t('other')}>
        <Fields canEdit={form.canEdit}>
          <Field path="deEscalationCooldownSeconds" label={t('cooldown')} form={form} />
          <Field path="eventLiabilityShards" label={t('shards')} form={form} />
          <Field path="holdTtlSeconds" label={t('holdTtl')} form={form} />
        </Fields>
      </Section>
    </div>
  );
}
