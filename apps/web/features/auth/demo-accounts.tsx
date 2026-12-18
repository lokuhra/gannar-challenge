'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Button } from 'ui';
import { DEMO_CREDENTIALS, type DemoRole } from './demo-credentials';

const DEMO_ROLES = Object.keys(DEMO_CREDENTIALS) as DemoRole[];

/** Shows the public demo accounts with one-click entry so a reviewer is never stuck (spec 004). */
export function DemoAccounts({
  isPending,
  onEnter,
}: {
  isPending: boolean;
  onEnter: (role: DemoRole) => void;
}): ReactElement {
  const t = useTranslations('backoffice.login');
  return (
    <section aria-labelledby="demo-credentials" className="space-y-2 border-t border-border pt-4">
      <h2 id="demo-credentials" className="text-sm font-semibold">
        {t('demoCredentials')}
      </h2>
      <dl className="space-y-1 font-mono text-sm">
        {DEMO_ROLES.map((role) => (
          <div key={role} className="flex gap-2">
            <dt>{DEMO_CREDENTIALS[role].username}</dt>
            <dd>{DEMO_CREDENTIALS[role].password}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={isPending}
          onClick={() => {
            onEnter('operator');
          }}
        >
          {t('enterAsOperator')}
        </Button>
        <Button
          variant="outline"
          disabled={isPending}
          onClick={() => {
            onEnter('viewer');
          }}
        >
          {t('enterAsViewer')}
        </Button>
      </div>
    </section>
  );
}
