import type { Page } from '@playwright/test';
import { expect, open, test } from './support';

/**
 * T168: reviewers open the dev tools. An anonymous visitor's page load has no console error, no page error and no
 * failed request (network failure or status 400 and above). Runs once per locale.
 */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page: ${error.message}`));
  page.on('requestfailed', (request) => {
    problems.push(`failed: ${request.url()} ${request.failure()?.errorText ?? ''}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      problems.push(`${String(response.status())}: ${response.url()}`);
    }
  });
  return problems;
}

async function load(page: Page, url: string): Promise<void> {
  await open(page, url);
  await page.waitForLoadState('networkidle');
}

test('a visitor loads the home page with no failed request and no console error', async ({
  app,
}) => {
  const problems = watch(app);
  await load(app, '/');
  expect(problems).toEqual([]);
});

test('a visitor loads a match page with no failed request and no console error', async ({
  app,
}) => {
  // Found on a page of its own, so leaving the list cannot abort the requests under watch.
  const list = await app.context().newPage();
  await load(list, '/upcoming');
  const href = await list.locator('main a[href^="/match/"]').first().getAttribute('href');
  await list.close();
  expect(href).not.toBeNull();

  const problems = watch(app);
  await load(app, href ?? '');
  expect(problems).toEqual([]);
});

test('a visitor loads the back office login with no failed request and no console error', async ({
  app,
}) => {
  const problems = watch(app);
  await load(app, '/backoffice/login');
  expect(problems).toEqual([]);
});
