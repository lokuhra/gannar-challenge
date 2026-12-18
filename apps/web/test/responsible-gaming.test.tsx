import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { getMessages, LOCALES } from 'i18n';
import { ResponsibleGamingPage } from '../features/responsible/responsible-page';

describe('responsible gaming page (T41b)', () => {
  it.each(LOCALES)('explains limits and every risk level in %s', (locale) => {
    const messages = getMessages(locale);
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <ResponsibleGamingPage />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.responsible.title);
    for (const level of ['LOW', 'MEDIUM', 'HIGH', 'BLOCKED'] as const) {
      expect(screen.getByText(messages.riskLevel[level])).toBeInTheDocument();
      expect(document.body).toHaveTextContent(messages.responsible[`level${level}`]);
    }
    expect(document.body.textContent).not.toMatch(/\{|\}/);
  });
});
