import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { screensDir } from './screens';
import { expect, firstOdds, openBettableList, test } from './support';

// T48 / T48b evidence: the sportsbook at desktop (1440) and mobile (390) widths, to compare with
// design/gannar/reference/screens (not part of the public copy). Screens: T48c-screens, see screens.ts.
const OUT = screensDir('T48c-screens');
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const;

async function shot(page: Page, name: string, fullPage = false, hover?: Locator): Promise<void> {
  await hover?.hover();
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}

for (const size of SIZES) {
  test(`sportsbook screens at ${size.name}`, async ({ app, t }) => {
    await app.setViewportSize({ width: size.width, height: size.height });

    // Loading state: hold the match request so the spinner stays on screen
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await app.route('**/api/demo/match', async (route) => {
      await gate;
      await route.continue();
    });
    await app.goto('/');
    await expect(app.getByRole('status', { name: t('common.loading') }).first()).toBeVisible();
    await shot(app, `${size.name}-01-spinner`);
    release();

    // Shots of the list and the picks use Upcoming (PRE matches only): the home opens on Live or on the
    // first upcoming section depending on the demo clock (D936), and a live card can be locked or finished.
    await openBettableList(app);
    await expect(app.getByRole('article').first()).toBeVisible();
    await shot(app, `${size.name}-02-list`, true);

    if (size.width >= 1101) {
      await shot(
        app,
        `${size.name}-02b-side-menu-hover`,
        false,
        app.getByRole('link', { name: t('menu.football') }),
      );
    }

    if (size.width < 1101) {
      // On desktop the menu is the side rail, already in every shot; on a phone it is the drawer
      await app.getByRole('button', { name: t('menu.open') }).click();
      await expect(app.getByRole('dialog')).toBeVisible();
      await shot(app, `${size.name}-03-drawer`);
      await app.keyboard.press('Escape');
    }

    await firstOdds(app).click();
    await shot(app, `${size.name}-04-list-with-pick`);

    // The card's link to the event: after a pick it also holds the focus-only skip link (D946)
    await app.getByRole('article').first().locator('a[href^="/match/"]').click();
    await app.waitForURL('**/match/*');
    await expect(app.getByRole('region').first()).toBeVisible();
    await shot(app, `${size.name}-05-event`, true);

    if (size.width < 1101) {
      await app.getByRole('button', { name: /^(Bet slip|Boleto|Bilhete)/ }).click();
      await expect(app.getByRole('dialog')).toBeVisible();
      await shot(app, `${size.name}-06-sheet`);
    }
  });
}
