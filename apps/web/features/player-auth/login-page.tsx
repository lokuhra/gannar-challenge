'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { Button, Card, Input } from 'ui';
import { Wordmark } from '../../components/wordmark';
import { ApiFailure } from '../betting/betting-api';
import { useLogin } from './use-login';
import { DEMO_PLAYER_PASSWORD, DEMO_PLAYER_USERNAMES } from './demo-players';
import { safeNext } from './next-path';

type Problem = 'invalid' | 'rateLimited' | 'error' | null;

function problemOf(error: unknown): Problem {
  if (!(error instanceof ApiFailure)) return 'error';
  if (error.status === 401) return 'invalid';
  return error.status === 429 ? 'rateLimited' : 'error';
}

function DemoAccounts({ onPick }: { onPick: (username: string) => void }): ReactElement {
  const t = useTranslations('playerLogin');
  return (
    <section
      aria-labelledby="player-demo-accounts"
      className="space-y-2 border-t border-border pt-4"
    >
      <h2 id="player-demo-accounts" className="text-sm font-semibold">
        {t('demoAccounts')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('demoHint')}</p>
      <ul className="grid grid-cols-2 gap-2">
        {DEMO_PLAYER_USERNAMES.map((username) => (
          <li key={username}>
            <button
              type="button"
              onClick={() => {
                onPick(username);
              }}
              className="w-full rounded-md bg-secondary px-3 py-2 text-left font-mono text-sm outline-none hover:bg-secondary-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
            >
              {username}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {t('password')}: <code className="font-mono">{DEMO_PLAYER_PASSWORD}</code>
      </p>
    </section>
  );
}

function Field({
  label,
  value,
  autoComplete,
  type,
  onChange,
}: {
  label: string;
  value: string;
  autoComplete: string;
  type?: 'password';
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold">{label}</span>
      <Input
        value={value}
        autoComplete={autoComplete}
        {...(type ? { type } : {})}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function LoginForm({ next }: { next: string }): ReactElement {
  const t = useTranslations('playerLogin');
  const router = useRouter();
  const login = useLogin();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<Problem>(null);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setProblem(null);
    try {
      await login.mutateAsync({ username, password });
      router.push(next);
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        className="space-y-3"
      >
        <Field
          label={t('username')}
          value={username}
          autoComplete="username"
          onChange={setUsername}
        />
        <Field
          label={t('password')}
          value={password}
          autoComplete="current-password"
          type="password"
          onChange={setPassword}
        />
        {problem === null ? null : (
          <p role="alert" className="text-sm text-destructive-text">
            {t(problem)}
          </p>
        )}
        <Button type="submit" disabled={login.isPending} className="w-full">
          {t('submit')}
        </Button>
      </form>
      <DemoAccounts
        onPick={(picked) => {
          setUsername(picked);
          setPassword(DEMO_PLAYER_PASSWORD);
        }}
      />
    </>
  );
}

/** `/login`: the demo players sign in here (no sign-up). The demo accounts box fills the form in one click. */
export function PlayerLoginPage(): ReactElement {
  const t = useTranslations('playerLogin');
  const common = useTranslations('common');
  const next = safeNext(useSearchParams().get('next'));
  return (
    <div className="mx-auto flex max-w-md justify-center py-6">
      <Card className="w-full space-y-4 p-6">
        <Wordmark label={common('appName')} className="h-8 w-auto text-foreground" />
        <h1 className="text-2xl font-extrabold">{t('title')}</h1>
        <LoginForm next={next} />
      </Card>
    </div>
  );
}
