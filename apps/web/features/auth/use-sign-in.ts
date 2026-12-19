'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BACKOFFICE_PATH } from '../../lib/constants';

const LOGIN_ENDPOINT = '/api/backoffice/auth/login';

/** `rateLimited` is the 429 of the login limit (D149): too many attempts, not a wrong password. */
export type SignInError = 'invalid' | 'rateLimited';

export interface Credentials {
  username: string;
  password: string;
}

/** Posts the credentials to the BFF; the session cookie is set by the API through it. */
export function useSignIn(): {
  signIn: (credentials: Credentials) => Promise<void>;
  error: SignInError | null;
  isPending: boolean;
} {
  const router = useRouter();
  const [error, setError] = useState<SignInError | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function signIn(credentials: Credentials): Promise<void> {
    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(LOGIN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      if (!response.ok) {
        setError(response.status === 429 ? 'rateLimited' : 'invalid');
        return;
      }
      router.push(BACKOFFICE_PATH);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  return { signIn, error, isPending };
}
