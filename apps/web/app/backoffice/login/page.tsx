import type { ReactElement } from 'react';
import { LoginForm } from '../../../features/auth/login-form';

export default function LoginPage(): ReactElement {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <LoginForm />
    </main>
  );
}
