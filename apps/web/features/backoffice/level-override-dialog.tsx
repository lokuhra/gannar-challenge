'use client';

import { RISK_LEVELS, type PlayerRiskDetail, type RiskLevel } from 'contracts';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from 'ui';
import { BackofficeApiError } from './backoffice-api';
import { SelectField } from './select-field';
import { useSetLevelOverride } from './use-backoffice';

const MIN_REASON = 5;

type ErrorKey = 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_FAILED' | 'INTERNAL';

function errorKey(error: Error | null): ErrorKey | null {
  if (error === null) return null;
  if (error instanceof BackofficeApiError) {
    if (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND') return error.code;
    if (error.code === 'VALIDATION_FAILED') return error.code;
  }
  return 'INTERNAL';
}

function FailureLine({ error }: { error: Error | null }): ReactElement | null {
  const t = useTranslations('error');
  const key = errorKey(error);
  if (key === null) return null;
  return (
    <p role="alert" className="text-sm text-destructive-text">
      {t(key)}
    </p>
  );
}

function ReasonField({
  value,
  onChange,
  isInvalid,
}: {
  value: string;
  onChange: (value: string) => void;
  isInvalid: boolean;
}): ReactElement {
  const t = useTranslations('backoffice.players');
  return (
    <>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">{t('overrideReason')}</span>
        <textarea
          className="gnr-input h-24"
          value={value}
          maxLength={500}
          aria-invalid={isInvalid}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </label>
      {isInvalid ? (
        <p className="text-sm text-destructive-text">{t('overrideReasonTooShort')}</p>
      ) : null}
    </>
  );
}

function OverrideForm({
  player,
  onDone,
}: {
  player: PlayerRiskDetail;
  onDone: () => void;
}): ReactElement {
  const t = useTranslations();
  const [picked, setPicked] = useState<RiskLevel | null>(null);
  const level = picked ?? player.level;
  const [reason, setReason] = useState('');
  const [isReasonInvalid, setIsReasonInvalid] = useState(false);
  const mutation = useSetLevelOverride(player.playerId);

  function submit(next: RiskLevel | null): void {
    if (reason.trim().length < MIN_REASON) {
      setIsReasonInvalid(true);
      return;
    }
    setIsReasonInvalid(false);
    mutation.mutate({ level: next, reason: reason.trim() }, { onSuccess: onDone });
  }

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    submit(level);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <SelectField
        label={t('backoffice.players.overrideLevel')}
        value={level}
        options={RISK_LEVELS.map((value) => ({ value, label: t(`riskLevel.${value}`) }))}
        onChange={setPicked}
      />
      <ReasonField value={reason} onChange={setReason} isInvalid={isReasonInvalid} />
      <FailureLine error={mutation.error} />
      <div className="flex flex-wrap justify-end gap-2">
        {player.isLevelOverridden ? (
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => {
              submit(null);
            }}
          >
            {t('backoffice.players.overrideClear')}
          </Button>
        ) : null}
        <Button type="submit" disabled={mutation.isPending}>
          {t('backoffice.players.overrideApply')}
        </Button>
      </div>
    </form>
  );
}

/** Operator-only dialog: fix the player's level, or clear the override, with a required reason. */
export function LevelOverrideDialog({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{t('backoffice.players.overrideTitle')}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('common.close')}>
        <DialogTitle>{t('backoffice.players.overrideTitle')}</DialogTitle>
        <DialogDescription>{t('backoffice.players.overrideDescription')}</DialogDescription>
        <OverrideForm
          player={player}
          onDone={() => {
            setIsOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
