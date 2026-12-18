'use client';

import type { RiskLevel } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { RiskLevelBadge } from 'ui';

export function LevelBadge({ level }: { level: RiskLevel }): ReactElement {
  const t = useTranslations('riskLevel');
  return <RiskLevelBadge level={level} label={t(level)} />;
}
