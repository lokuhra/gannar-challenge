import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { DecisionsPage } from '../../features/backoffice/decisions-page';
import { formatLocalDateTime, parseLocalDateTime } from '../../features/backoffice/local-datetime';
import { mockBackoffice, ok } from './mock-api';
import { renderPage } from './render';

describe('local date-time text (T88)', () => {
  it('shows day first in es and pt, month first in en', () => {
    expect(formatLocalDateTime('2026-12-19T08:05', 'es')).toBe('19/12/2026 08:05');
    expect(formatLocalDateTime('2026-12-19T08:05', 'pt')).toBe('19/12/2026 08:05');
    expect(formatLocalDateTime('2026-12-19T08:05', 'en')).toBe('12/19/2026 08:05');
    expect(formatLocalDateTime('', 'es')).toBe('');
  });

  it('parses what the operator typed back to the ISO local value', () => {
    expect(parseLocalDateTime('19/12/2026 08:05', 'es')).toBe('2026-12-19T08:05');
    expect(parseLocalDateTime('19/12/2026', 'pt')).toBe('2026-12-19T00:00');
    expect(parseLocalDateTime('12/19/2026 8:05', 'en')).toBe('2026-12-19T08:05');
    expect(parseLocalDateTime('31/02/2026 08:05', 'es')).toBeUndefined();
    expect(parseLocalDateTime('12/19/2026', 'es')).toBeUndefined();
    expect(parseLocalDateTime('garbage', 'en')).toBeUndefined();
  });
});

describe.each(['en', 'es', 'pt'] as const)('Decisions date filters in %s', (locale: Locale) => {
  const t = getMessages(locale).backoffice.decisions;

  it('accepts the typed date in the UI language and sends the ISO instant', async () => {
    const api = mockBackoffice({
      'GET /decisions': () => ok('listDecisions', { items: [], nextCursor: null }),
    });
    renderPage(<DecisionsPage />, locale);
    const from = screen.getByLabelText(t.from);
    expect(from).not.toHaveAttribute('type', 'datetime-local');
    expect(from).toHaveAttribute('placeholder', t.dateHint);
    await userEvent.type(from, locale === 'en' ? '12/19/2026 08:05' : '19/12/2026 08:05');
    await vi.waitFor(() => {
      expect(api.callsTo('GET', '/decisions').at(-1)?.search.get('from')).toBe(
        '2026-12-19T08:05:00.000Z',
      );
    });
  });

  it('flags text that is not a date', async () => {
    mockBackoffice({
      'GET /decisions': () => ok('listDecisions', { items: [], nextCursor: null }),
    });
    renderPage(<DecisionsPage />, locale);
    const to = screen.getByLabelText(t.to);
    await userEvent.type(to, '99/99/9999 99:99');
    await userEvent.tab();
    expect(to).toHaveAttribute('aria-invalid', 'true');
  });
});
