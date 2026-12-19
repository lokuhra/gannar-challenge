import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { DEMO_CREDENTIALS } from '../features/auth/demo-credentials';
import { LoginForm } from '../features/auth/login-form';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

const messages = getMessages('en');

function renderForm(): void {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LoginForm />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
});

describe('LoginForm', () => {
  it('shows both demo accounts', () => {
    renderForm();
    expect(screen.getByText(DEMO_CREDENTIALS.operator.password)).toBeInTheDocument();
    expect(screen.getByText(DEMO_CREDENTIALS.viewer.password)).toBeInTheDocument();
  });

  it('enters as viewer with one click and goes to the back office', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    renderForm();
    await userEvent.click(
      screen.getByRole('button', { name: messages.backoffice.login.enterAsViewer }),
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/backoffice/auth/login');
    expect(init.body).toBe(JSON.stringify(DEMO_CREDENTIALS.viewer));
    expect(push).toHaveBeenCalledWith('/backoffice');
  });

  it('shows the localized error on a 401 and stays on the page', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 401 })));
    renderForm();
    await userEvent.type(screen.getByLabelText(messages.backoffice.login.username), 'x');
    await userEvent.type(screen.getByLabelText(messages.backoffice.login.password), 'y');
    await userEvent.click(screen.getByRole('button', { name: messages.backoffice.login.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.backoffice.login.invalid);
    expect(push).not.toHaveBeenCalled();
  });

  it('says to wait, not "wrong password", on a 429 (D149: parallel logins are refused)', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 429 })));
    renderForm();
    await userEvent.click(
      screen.getByRole('button', { name: messages.backoffice.login.enterAsOperator }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      messages.backoffice.login.rateLimited,
    );
    expect(push).not.toHaveBeenCalled();
  });
});
