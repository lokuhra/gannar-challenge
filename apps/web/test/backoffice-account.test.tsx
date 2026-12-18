import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { BackofficeAccountMenu } from '../features/account/backoffice-account-menu';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
const en = getMessages('en');
let calls: string[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return Promise.resolve(
        url.endsWith('/auth/me')
          ? Response.json({ username: 'viewer', role: 'viewer' })
          : new Response(null, { status: 204 }),
      );
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('back office account menu (T41b)', () => {
  it('shows username and role, and signs out', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <QueryClientProvider client={client}>
          <BackofficeAccountMenu />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: en.account.operatorMenu }));
    expect(await screen.findByText('viewer', { selector: 'p.font-bold' })).toBeInTheDocument();
    expect(screen.getByText(en.role.viewer)).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: en.nav.signOut }));
    await waitFor(() => {
      expect(calls).toContain('POST /api/backoffice/auth/logout');
    });
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/backoffice/login');
    });
  });
});
