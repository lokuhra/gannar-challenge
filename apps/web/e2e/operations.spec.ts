import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test } from './support';

// T64: the operator opens the live operations view from the nav; it shows rate, latency per stage, rejections and
// the slowest decisions from the real API, and passes axe in every language.
test('the live operations view shows the decision log of the last minutes', async ({ app, t }) => {
  await signIn(app, t, 'viewer');
  await app
    .getByRole('link', { name: t('nav.operations') })
    .first()
    .click();
  await expect(app.getByRole('heading', { name: t('backoffice.operations.title') })).toBeVisible();
  await expect(
    app.getByRole('table', { name: t('backoffice.operations.latencyByStage') }),
  ).toBeVisible();
  await expect(app.getByRole('table', { name: t('backoffice.operations.slowest') })).toBeVisible();
  await expect(
    app.getByRole('img', { name: new RegExp(t('backoffice.operations.rateChart')) }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page: app })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});
