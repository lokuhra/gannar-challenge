'use client';

import { DEMO_PROFILES, type DemoProfile } from 'contracts';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactElement, type ReactNode } from 'react';
import { Button, Card, CardBody, Input } from 'ui';
import { BackofficeApiError } from '../backoffice/backoffice-api';
import { useFormatters } from '../backoffice/format';
import { useCanEdit } from '../backoffice/use-backoffice';
import { SIMULATION_CAPS, StartSimulationSchema } from './limits';
import type { SimulationStatus } from './manager';
import {
  isLive,
  useSimulationStatus,
  useStartSimulation,
  useStopSimulation,
} from './use-simulation';

interface Draft {
  ratePerSecond: string;
  durationSeconds: string;
  players: string;
  mix: Record<DemoProfile, string>;
  chaos: boolean;
}

const DEFAULT_DRAFT: Draft = {
  ratePerSecond: '20',
  durationSeconds: '30',
  players: '50',
  mix: { casual: '50', high_roller: '10', sharp: '10', bot: '10', prober: '10', chaser: '10' },
  chaos: false,
};

const FULL = 100;

function toRequest(draft: Draft): unknown {
  const mix: Record<string, number> = {};
  for (const profile of DEMO_PROFILES) mix[profile] = Number(draft.mix[profile] || '0');
  return {
    ratePerSecond: Number(draft.ratePerSecond),
    durationSeconds: Number(draft.durationSeconds),
    players: Number(draft.players),
    mix,
    chaos: draft.chaos,
  };
}

function progressPercent(status: SimulationStatus): number {
  if (status.state === 'finished') return FULL;
  if (status.durationMs <= 0) return 0;
  return Math.min(FULL, Math.max(0, Math.round((status.elapsedMs / status.durationMs) * FULL)));
}

function NumberField({
  label,
  hint,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  max: number;
  disabled: boolean;
  onChange: (value: string) => void;
}): ReactElement {
  const hintId = useId();
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <span className="block text-sm font-semibold">{label}</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          step={1}
          value={value}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </label>
      <span id={hintId} className="block text-xs text-muted-foreground">
        {hint}
      </span>
    </div>
  );
}

function ResultFigure({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-bold">{children}</dd>
    </div>
  );
}

function Result({ status }: { status: SimulationStatus }): ReactElement | null {
  const t = useTranslations('backoffice.simulation');
  const tOverview = useTranslations('backoffice.overview');
  const { number } = useFormatters();
  const { result } = status;
  if (result === null) return null;
  const Icon = result.reconciliationOk ? CircleCheck : CircleAlert;
  return (
    <section className="space-y-2" aria-label={t('result')}>
      <h3 className="font-bold">{t('result')}</h3>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <ResultFigure label={t('requests')}>{number(result.requests)}</ResultFigure>
        <ResultFigure label={t('accepted')}>{number(result.accepted)}</ResultFigure>
        <ResultFigure label={t('rejected')}>{number(result.rejected)}</ResultFigure>
        <ResultFigure label={t('replays')}>{number(result.replays)}</ResultFigure>
        <ResultFigure label={t('errorsCount')}>{number(result.errors)}</ResultFigure>
        <ResultFigure label={t('p99')}>
          {tOverview('milliseconds', { value: number(result.p99Ms, 1) })}
        </ResultFigure>
      </dl>
      <p
        className={`inline-flex items-center gap-2 font-semibold ${
          result.reconciliationOk ? 'text-risk-low' : 'text-risk-blocked'
        }`}
      >
        <Icon aria-hidden={true} className="size-5" />
        <span>{t('reconciliation')}:</span>
        <span>{result.reconciliationOk ? t('reconciliationOk') : t('reconciliationMismatch')}</span>
      </p>
    </section>
  );
}

type ErrorKey = 'VALIDATION_FAILED' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'INTERNAL';

function ErrorLine({ error }: { error: Error | null }): ReactElement | null {
  const t = useTranslations('backoffice.simulation');
  const tError = useTranslations('error');
  if (error === null) return null;
  const code = error instanceof BackofficeApiError ? error.code : 'INTERNAL';
  const generic = (): string =>
    tError(
      (['VALIDATION_FAILED', 'UNAUTHORIZED', 'FORBIDDEN'] as string[]).includes(code)
        ? (code as ErrorKey)
        : 'INTERNAL',
    );
  const own = { INVALID_STATE: 'errors.busy', RATE_LIMITED: 'errors.cooldown' } as const;
  const message = code === 'INVALID_STATE' || code === 'RATE_LIMITED' ? t(own[code]) : generic();
  return (
    <p role="alert" className="text-sm text-destructive-text">
      {message}
    </p>
  );
}

type Edit = (patch: Partial<Draft>) => void;

function Mix({ draft, edit, live }: { draft: Draft; edit: Edit; live: boolean }): ReactElement {
  const t = useTranslations('backoffice.simulation');
  return (
    <fieldset className="space-y-2" disabled={live}>
      <legend className="text-sm font-semibold">{t('mix')}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {DEMO_PROFILES.map((profile) => (
          <ProfileWeight
            key={profile}
            profile={profile}
            value={draft.mix[profile]}
            onChange={(weight) => {
              edit({ mix: { ...draft.mix, [profile]: weight } });
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

function Parameters({
  draft,
  edit,
  live,
}: {
  draft: Draft;
  edit: Edit;
  live: boolean;
}): ReactElement {
  const t = useTranslations('backoffice.simulation');
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField
          label={t('rate')}
          hint={t('capHint', { max: SIMULATION_CAPS.ratePerSecond })}
          value={draft.ratePerSecond}
          max={SIMULATION_CAPS.ratePerSecond}
          disabled={live}
          onChange={(ratePerSecond) => {
            edit({ ratePerSecond });
          }}
        />
        <NumberField
          label={t('duration')}
          hint={t('capHint', { max: SIMULATION_CAPS.durationSeconds })}
          value={draft.durationSeconds}
          max={SIMULATION_CAPS.durationSeconds}
          disabled={live}
          onChange={(durationSeconds) => {
            edit({ durationSeconds });
          }}
        />
        <NumberField
          label={t('players')}
          hint={t('capHint', { max: SIMULATION_CAPS.players })}
          value={draft.players}
          max={SIMULATION_CAPS.players}
          disabled={live}
          onChange={(players) => {
            edit({ players });
          }}
        />
      </div>
      <Mix draft={draft} edit={edit} live={live} />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.chaos}
          disabled={live}
          onChange={(event) => {
            edit({ chaos: event.target.checked });
          }}
        />
        {t('chaos')}
      </label>
    </>
  );
}

function Progress({ status }: { status: SimulationStatus }): ReactElement {
  const t = useTranslations('backoffice.simulation');
  const { number } = useFormatters();
  const percent = progressPercent(status);
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label={t('progress')}
        aria-valuemin={0}
        aria-valuemax={FULL}
        aria-valuenow={percent}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full bg-primary" style={{ width: `${String(percent)}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">
        {t('requestsSent', { count: status.sent })} ({number(percent)}%)
      </p>
    </div>
  );
}

function Actions({
  status,
  starting,
  stopping,
  onStop,
}: {
  status: SimulationStatus | undefined;
  starting: boolean;
  stopping: boolean;
  onStop: () => void;
}): ReactElement {
  const t = useTranslations('backoffice.simulation');
  const live = isLive(status);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={live || starting}>
        {t('start')}
      </Button>
      {live ? (
        <Button
          variant="outline"
          disabled={status?.state === 'stopping' || stopping}
          onClick={onStop}
        >
          {t('stop')}
        </Button>
      ) : null}
      {status ? (
        <span className="text-sm text-muted-foreground">
          {t('stateLabel')}: {t(`state.${status.state}`)}
          {status.state === 'failed' ? ` - ${t('errors.SIMULATION_FAILED')}` : ''}
        </span>
      ) : null}
    </div>
  );
}

function Controls({ status }: { status: SimulationStatus | undefined }): ReactElement {
  const [draft, setDraft] = useState<Draft>(DEFAULT_DRAFT);
  const [invalid, setInvalid] = useState(false);
  const start = useStartSimulation();
  const stop = useStopSimulation();
  const live = isLive(status);
  const error = invalid
    ? new BackofficeApiError(400, 'VALIDATION_FAILED')
    : (start.error ?? stop.error);

  const submit = (event: { preventDefault: () => void }): void => {
    event.preventDefault();
    const parsed = StartSimulationSchema.safeParse(toRequest(draft));
    setInvalid(!parsed.success);
    if (parsed.success) start.mutate(parsed.data);
  };
  const edit: Edit = (patch) => {
    setInvalid(false);
    setDraft((current) => ({ ...current, ...patch }));
  };

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <Parameters draft={draft} edit={edit} live={live} />
      <ErrorLine error={error} />
      <Actions
        status={status}
        starting={start.isPending}
        stopping={stop.isPending}
        onStop={() => {
          stop.mutate();
        }}
      />
      {live && status ? <Progress status={status} /> : null}
      {status ? <Result status={status} /> : null}
    </form>
  );
}

function ProfileWeight({
  profile,
  value,
  onChange,
}: {
  profile: DemoProfile;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  const tProfile = useTranslations('profile');
  return (
    // Labels of one or two lines share a row: the inputs line up at the bottom of the cell
    <label className="flex flex-col justify-end gap-1">
      <span className="block text-sm">{tProfile(profile)}</span>
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        max={SIMULATION_CAPS.weight}
        step={1}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

/** Start/stop control of the traffic simulator. Operator only: the viewer never sees it (the server enforces it too). */
export function SimulationPanel(): ReactElement | null {
  const t = useTranslations('backoffice.simulation');
  const canEdit = useCanEdit();
  const status = useSimulationStatus(canEdit);
  if (!canEdit) return null;
  return (
    <Card>
      <CardBody>
        <section className="space-y-4" aria-labelledby="simulation-title">
          <div>
            <h2 id="simulation-title" className="text-lg font-bold">
              {t('title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('description')}</p>
          </div>
          <Controls status={status.data} />
        </section>
      </CardBody>
    </Card>
  );
}
