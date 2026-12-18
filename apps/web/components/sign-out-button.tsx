'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Button } from 'ui';
import { LOGIN_PATH } from '../lib/constants';

export function SignOutButton(): ReactElement {
  const t = useTranslations('nav');
  const router = useRouter();

  async function signOut(): Promise<void> {
    await fetch('/api/backoffice/auth/logout', { method: 'POST' });
    router.push(LOGIN_PATH);
    router.refresh();
  }

  return (
    <Button
      variant="ghost"
      onClick={() => {
        void signOut();
      }}
    >
      <LogOut aria-hidden={true} className="size-4" />
      {t('signOut')}
    </Button>
  );
}
