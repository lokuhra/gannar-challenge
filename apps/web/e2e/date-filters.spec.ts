import AxeBuilder from '@axe-core/playwright';
import { expect, open, signIn, test } from './support';

// T88: the back office date filters read and show the date in the UI language (dd/mm/yyyy in es and pt),
// stay usable with the keyboard, pass axe at 390 and 1280, and the API still gets an ISO instant.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const width of [1280, 390]) {
  test(`decisions date filters follow the UI language at ${String(width)}px`, async ({
    app,
    t,
    uiLocale,
  }) => {
    await app.setViewportSize({ width, height: 900 });
    await signIn(app, t, 'operator');
    await open(app, '/backoffice/decisions');
    const from = app.getByLabel(t('backoffice.decisions.from'), { exact: true });
    const typed = uiLocale === 'en' ? '12/19/2026 08:05' : '19/12/2026 08:05';
    await expect(from).toHaveAttribute('placeholder', t('backoffice.decisions.dateHint'));

    const request = app.waitForRequest(
      (req) => req.url().includes('/decisions') && req.url().includes('from='),
    );
    await from.focus();
    await app.keyboard.type(typed);
    const sent = new URL((await request).url()).searchParams.get('from') ?? '';
    // Local time zone of the browser; the value is an ISO instant either way
    expect(new Date(sent).toISOString()).toBe(sent);
    expect(new Date(sent).getFullYear()).toBe(2026);
    await app.keyboard.press('Tab');
    await expect(from).toHaveValue(typed);

    const to = app.getByLabel(t('backoffice.decisions.to'), { exact: true });
    await to.fill('99/99/9999 99:99');
    await app.keyboard.press('Tab');
    await expect(to).toHaveAttribute('aria-invalid', 'true');

    const results = await new AxeBuilder({ page: app }).withTags(WCAG_TAGS).analyze();
    expect(
      results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
      ),
    ).toEqual([]);
  });
}
