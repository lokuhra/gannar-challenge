'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BACKOFFICE_PATH } from '../../lib/constants';

const LOGIN_ENDPOINT = '/api/backoffice/auth/login';

export interface Credentials {
  username: string;
  password: string;
}

/** Posts the credentials to the BFF; the session cookie is set by the API through it. */
export function useSignIn(): {
  signIn: (credentials: Credentials) => Promise<void>;
  hasError: boolean;
  isPending: boolean;
} {
  const router = useRouter();
  const [hasError, setHasError] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function signIn(credentials: Credentials): Promise<void> {
    setIsPending(true);
    setHasError(false);
    try {
      const response = await fetch(LOGIN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      if (!response.ok) {
        setHasError(true);
        return;
      }
      router.push(BACKOFFICE_PATH);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  return { signIn, hasError, isPending };
}
