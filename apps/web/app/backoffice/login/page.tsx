import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { LoginForm } from '../../../features/auth/login-form';

export default function LoginPage(): ReactElement {
  const t = useTranslations('demoBanner');
  return (
    <div className="flex min-h-screen flex-col">
      <p
        role="note"
        className="bg-demo-banner px-3 py-1 text-center text-xs font-semibold text-demo-banner-text"
      >
        {t('text')}
      </p>
      <main className="flex flex-1 items-center justify-center p-4">
        <LoginForm />
      </main>
    </div>
  );
}
