import { expect, open, signIn, test } from './support';

// CA-6: the viewer cannot edit rules: no edit controls in the UI and 403 from the API.
test('viewer sees the rules read-only and the API refuses a publish', async ({ app, t }) => {
  await signIn(app, t, 'viewer');
  await open(app, '/backoffice/rules');
  await expect(
    app.getByRole('heading', { name: t('backoffice.rules.title'), level: 1 }),
  ).toBeVisible();
  await expect(app.getByText(t('backoffice.rules.readOnly'))).toBeVisible();
  await expect(app.getByRole('button', { name: t('backoffice.rules.save') })).toHaveCount(0);
  await expect(app.getByLabel(t('backoffice.rules.reasonLabel'))).toHaveCount(0);
  await expect(app.getByRole('textbox')).toHaveCount(0);

  const active = await app.request.get('/api/backoffice/rules/active');
  expect(active.status()).toBe(200);
  const version = (await active.json()) as { version: number; rules: unknown };
  const publish = await app.request.post('/api/backoffice/rules', {
    data: { baseVersion: version.version, rules: version.rules, reason: 'viewer must not publish' },
  });
  expect(publish.status()).toBe(403);
});

test('operator sees the edit controls', async ({ app, t }) => {
  await signIn(app, t, 'operator');
  await open(app, '/backoffice/rules');
  await expect(app.getByRole('button', { name: t('backoffice.rules.save') })).toBeVisible();
});
