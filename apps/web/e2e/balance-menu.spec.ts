import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { screensDir } from './screens';
import { expect, openPlayerFront, test } from './support';

// T105: the currency menu of the header balance, compared with design/gannar/reference-currency-menu.png (not part of the public copy).
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ROOT = path.resolve(__dirname, '../../..');
const OUT = screensDir('T105-screens');
const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

/** The reference and our menu next to each other, both at their own pixels (zoom 1). */
async function sideBySide(page: Page, ours: Buffer, name: string): Promise<void> {
  const referencePath = path.join(ROOT, 'design/gannar/reference-currency-menu.png');
  // The public copy does not ship the gannar.com screenshot: no side-by-side sheet, the assertions still run
  if (!existsSync(referencePath)) return;
  const reference = readFileSync(referencePath);
  const image = (label: string, png: Buffer): string =>
    `<figure style="margin:0"><figcaption>${label}</figcaption><img src="data:image/png;base64,${png.toString('base64')}"></figure>`;
  const sheet = await page.context().newPage();
  await sheet.setContent(
    `<body style="margin:0;display:flex;gap:16px;align-items:flex-start;width:max-content;background:#fff;font:14px sans-serif">${image('gannar.com', reference)}${image('ours', ours)}</body>`,
  );
  await sheet.locator('body').screenshot({ path: path.join(OUT, `${name}.png`) });
  await sheet.close();
}

for (const viewport of SIZES) {
  test(`currency menu at ${String(viewport.width)}px: layout, honest rows, top-up and axe`, async ({
    app,
    t,
    uiLocale,
  }) => {
    await app.setViewportSize(viewport);
    await openPlayerFront(app);
    const trigger = app.getByRole('button', { name: new RegExp(t('account.balanceMenu')) });
    await trigger.click();
    const panel = app.getByRole('dialog', { name: t('account.balanceMenu') });
    await expect(panel.getByRole('searchbox')).toBeFocused();
    const box = await panel.boundingBox();
    expect(box?.width).toBeCloseTo(340, 0);
    const rows = panel.getByRole('list', { name: t('account.noBalance') }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toHaveCSS('cursor', 'default');
    const results = await new AxeBuilder({ page: app }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${String(v.nodes.length)}`)).toEqual([]);

    const x = Math.max(0, (box?.x ?? 0) - 53);
    const clip = { x, y: (await trigger.boundingBox())?.y ?? 0, width: 449, height: 0 };
    clip.y = Math.max(0, clip.y - 25);
    clip.width = Math.min(clip.width, viewport.width - x);
    // At least the reference's height, and down to the bottom of our panel (it also has total/held/available)
    const bottom = (box?.y ?? 0) + (box?.height ?? 0) + 16;
    clip.height = Math.min(Math.max(651, bottom - clip.y), viewport.height - clip.y);
    const ours = await app.screenshot({ clip });
    await sideBySide(app, ours, `${uiLocale}-${String(viewport.width)}-menu`);

    await panel.getByRole('button', { name: t('account.resetBalance') }).click();
    await expect(panel.getByRole('status')).toContainText(/\S/);
    await app.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    const cashier = app.getByRole('button', { name: t('account.cashierLabel') });
    if (viewport.width < 640) await expect(cashier).toBeHidden();
    else {
      await cashier.click();
      await expect(panel.getByRole('status')).toContainText(/\S/);
    }
    expect(await app.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  });
}
