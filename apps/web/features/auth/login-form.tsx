'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { Button, Card, Input } from 'ui';
import { Wordmark } from '../../components/wordmark';
import { DemoAccounts } from './demo-accounts';
import { DEMO_CREDENTIALS } from './demo-credentials';
import { useSignIn } from './use-sign-in';

export function LoginForm(): ReactElement {
  const t = useTranslations('backoffice.login');
  const common = useTranslations('common');
  const { signIn, hasError, isPending } = useSignIn();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    void signIn({ username, password });
  }

  return (
    <Card className="w-full max-w-md space-y-4 p-6">
      <Wordmark label={common('appName')} className="h-8 w-auto text-foreground" />
      <h1 className="text-2xl font-extrabold">{t('title')}</h1>
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm font-semibold">{t('username')}</span>
          <Input
            value={username}
            autoComplete="username"
            onChange={(event) => {
              setUsername(event.target.value);
            }}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-semibold">{t('password')}</span>
          <Input
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        {hasError ? (
          <p role="alert" className="text-sm text-destructive-text">
            {t('invalid')}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="w-full">
          {t('submit')}
        </Button>
      </form>
      <DemoAccounts
        isPending={isPending}
        onEnter={(role) => {
          void signIn(DEMO_CREDENTIALS[role]);
        }}
      />
    </Card>
  );
}
