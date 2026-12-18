'use client';

import { Ban, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Card, CardBody } from 'ui';
import { useMoney } from '../account/use-account';

/** Default rule set values (specs/002, rule set v1) explained in plain words. */
const DEFAULTS = {
  min: '0.10',
  max: '500.00',
  maxLive: '250.00',
  payout: '50000.00',
  exposure: '100000.00',
  selections: 3,
  velocity: 20,
} as const;
const CURRENCY = 'EUR';

const LEVELS = [
  { level: 'LOW', icon: ShieldCheck, tone: 'text-risk-low' },
  { level: 'MEDIUM', icon: ShieldAlert, tone: 'text-risk-medium' },
  { level: 'HIGH', icon: TriangleAlert, tone: 'text-risk-high' },
  { level: 'BLOCKED', icon: Ban, tone: 'text-risk-blocked' },
] as const;

/** `/responsible-gaming`: the stake and exposure limits and the risk levels, without jargon. */
export function ResponsibleGamingPage(): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const eur = (amount: string): string => money(amount, CURRENCY);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-extrabold">{t('responsible.title')}</h1>
      <p className="text-foreground-alt">{t('responsible.intro')}</p>
      <Card>
        <CardBody>
          <h2 className="text-lg font-bold">{t('responsible.limitsTitle')}</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              {t('responsible.limitStake', {
                min: eur(DEFAULTS.min),
                max: eur(DEFAULTS.max),
                maxLive: eur(DEFAULTS.maxLive),
              })}
            </li>
            <li>{t('responsible.limitPayout', { amount: eur(DEFAULTS.payout) })}</li>
            <li>{t('responsible.limitSelections', { count: DEFAULTS.selections })}</li>
            <li>{t('responsible.limitExposure', { amount: eur(DEFAULTS.exposure) })}</li>
            <li>{t('responsible.limitVelocity', { count: DEFAULTS.velocity })}</li>
          </ul>
          <p className="text-sm text-muted-foreground">{t('responsible.limitNote')}</p>
        </CardBody>
      </Card>
      <Card>
        <CardBody>
          <h2 className="text-lg font-bold">{t('responsible.levelsTitle')}</h2>
          <p className="text-foreground-alt">{t('responsible.levelsIntro')}</p>
          <ul className="space-y-2">
            {LEVELS.map(({ level, icon: Icon, tone }) => (
              <li key={level} className="flex items-start gap-3">
                <Icon aria-hidden={true} className={`mt-0.5 size-5 shrink-0 ${tone}`} />
                <span>
                  <strong>{t(`riskLevel.${level}`)}</strong>: {t(`responsible.level${level}`)}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardBody>
          <h2 className="text-lg font-bold">{t('responsible.reasonsTitle')}</h2>
          <p>{t('responsible.reasonsBody')}</p>
        </CardBody>
      </Card>
    </div>
  );
}
