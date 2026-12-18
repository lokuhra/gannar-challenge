import { Suspense, type ReactElement } from 'react';
import { PlayerLoginPage } from '../../../features/player-auth/login-page';

export default function Page(): ReactElement {
  // useSearchParams needs a Suspense boundary under the App Router
  return (
    <Suspense fallback={null}>
      <PlayerLoginPage />
    </Suspense>
  );
}
