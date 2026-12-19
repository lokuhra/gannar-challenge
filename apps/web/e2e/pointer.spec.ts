import AxeBuilder from '@axe-core/playwright';
import type { ElementHandle, Page } from '@playwright/test';
import {
  expect,
  open,
  openBettableList,
  pickFirstSelection,
  placeBet,
  runSimulator,
  signIn,
  test,
} from './support';

// T103: everything clickable shows the pointer and reacts to hover; nothing disabled does.
const CLICKABLE = [
  'button',
  'a[href]',
  'summary',
  'select',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'label[for]',
  'label:has(input[type="checkbox"])',
  'label:has(input[type="radio"])',
  ...[
    'button',
    'tab',
    'option',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'switch',
    'checkbox',
    'radio',
    'combobox',
  ].map((role) => `[role="${role}"]`),
].join(', ');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface Found {
  handle: ElementHandle<Element>;
  name: string;
  /** Elements drawn the same way are hovered once. */
  kind: string;
  cursor: string;
  isDisabled: boolean;
  skipsHover: boolean;
}

async function describeElement(handle: ElementHandle<Element>): Promise<Found | null> {
  if (!(await handle.isVisible())) return null;
  const info = await handle.evaluate((node) => {
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return null;
    const label = (node.getAttribute('aria-label') ?? node.textContent).trim().slice(0, 40);
    const tag = node.tagName.toLowerCase();
    const states = ['role', 'aria-selected', 'aria-pressed', 'aria-current', 'data-state'].map(
      (attribute) => node.getAttribute(attribute) ?? '',
    );
    return {
      name: `${tag} "${label}"`,
      kind: [tag, node.getAttribute('class') ?? '', ...states].join('|'),
      cursor: getComputedStyle(node).cursor,
      isDisabled:
        node.matches(':disabled, [aria-disabled="true"], [data-disabled]') ||
        node.querySelector('input:disabled') !== null,
      // A field's label only names it; an item already highlighted by the keyboard looks hovered.
      skipsHover:
        node.matches('label[for]:not(:has(input))') || node.hasAttribute('data-highlighted'),
    };
  });
  return info === null ? null : { handle, ...info };
}

/** What a hover can visibly change, on the element, its children and their pseudo-elements. */
async function look(handle: ElementHandle<Element>): Promise<string> {
  return handle.evaluate((node) => {
    const target = node.closest('label') ?? node;
    return [target, ...target.querySelectorAll('*')]
      .flatMap((element) =>
        [null, '::before', '::after'].map((pseudo) => {
          const style = getComputedStyle(element, pseudo);
          return [
            style.color,
            style.backgroundColor,
            style.backgroundImage,
            style.borderTopColor,
            style.borderBottomColor,
            style.boxShadow,
            style.textDecorationLine,
            style.outlineStyle,
            style.outlineColor,
            style.filter,
            style.opacity,
            style.transform,
            style.translate,
          ].join(',');
        }),
      )
      .join(';');
  });
}

const hovered = new Set<string>();

/** Every visible clickable element under `root` has the pointer and a hover state; disabled ones have neither. */
async function expectClickable(page: Page, where: string, root = 'body'): Promise<void> {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  const handles = await page.locator(root).locator(CLICKABLE).elementHandles();
  const problems: string[] = [];
  let seen = 0;
  for (const handle of handles) {
    const found = await describeElement(handle as ElementHandle<Element>);
    if (found === null) continue;
    seen += 1;
    if (found.isDisabled) {
      if (found.cursor === 'pointer') problems.push(`pointer on disabled ${found.name}`);
      continue;
    }
    if (found.cursor !== 'pointer') problems.push(`cursor ${found.cursor}: ${found.name}`);
    if (found.skipsHover || hovered.has(found.kind)) continue;
    hovered.add(found.kind);
    await page.mouse.move(0, 0);
    const before = await look(found.handle);
    await found.handle.hover({ timeout: 3000 }).catch(() => undefined);
    if ((await look(found.handle)) === before) problems.push(`no hover: ${found.name}`);
  }
  await page.mouse.move(0, 0);
  expect(seen, `${where}: nothing clickable found`).toBeGreaterThan(0);
  expect.soft(problems, where).toEqual([]);
}

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${String(v.nodes.length)}`)).toEqual([]);
}

test.beforeAll(() => {
  runSimulator(1000 + Math.floor(Math.random() * 90_000));
});

test.beforeEach(() => {
  hovered.clear();
});

test('the player front: lists, slip, menus and event page', async ({ app, t }) => {
  test.setTimeout(240_000);
  await app.setViewportSize({ width: 1440, height: 900 });
  await openBettableList(app);
  await pickFirstSelection(app);
  await expectClickable(app, 'upcoming list with a pick');
  await expectNoViolations(app);

  await app.getByRole('combobox', { name: t('sportsbook.marketColumn1') }).click();
  await expectClickable(app, 'market select', '[role="listbox"]');
  await app.keyboard.press('Escape');

  await placeBet(app, t, '1.00');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await app.getByRole('tab', { name: t('slip.tabMyBets') }).click();
  await expectClickable(app, 'slip, my bets tab', 'aside');

  await app
    .locator('header')
    .getByRole('button', { name: t('account.menuLabel') })
    .click();
  await expectClickable(app, 'account menu', '[role="menu"]');
  await app.keyboard.press('Escape');

  await app.locator('header [aria-live="polite"]').click();
  // The balance opens the currency menu, a dialog (T105)
  await expectClickable(app, 'currency menu', '[role="dialog"]');
  await app.keyboard.press('Escape');

  await app
    .locator('header')
    .getByRole('button', { name: /English|Español|Português/ })
    .click();
  await expectClickable(app, 'language menu', '[role="menu"]');
  await app.keyboard.press('Escape');

  await app.locator('main article a').first().click();
  await expect(app.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expectClickable(app, 'event page');
  await expectNoViolations(app);

  for (const path of ['/', '/live', '/bets', '/responsible-gaming']) {
    await open(app, path);
    await app.waitForLoadState('networkidle');
    await expectClickable(app, path);
  }
});

test('the player login and the phone drawers', async ({ app, t }) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await open(app, '/login');
  await expectClickable(app, '/login');
  await expectNoViolations(app);

  await app.setViewportSize({ width: 390, height: 844 });
  await open(app, '/upcoming');
  await app.getByRole('button', { name: t('menu.open') }).click();
  await expectClickable(app, 'menu drawer', '[role="dialog"]');
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: t('slip.openSheet').replace('{count}', '0') }).click();
  await expectClickable(app, 'slip sheet', '[role="dialog"]');
});

test('the back office: every page, its dialogs and filters', async ({ app, t }) => {
  test.setTimeout(240_000);
  await app.setViewportSize({ width: 1440, height: 900 });
  await open(app, '/backoffice/login');
  await expectClickable(app, 'back office login');
  await signIn(app, t, 'operator');
  // The overview keeps a stream open, so there is no idle network to wait for
  await expect(app.getByRole('table').first()).toBeVisible();
  await expectClickable(app, 'overview');

  await open(app, '/backoffice/players');
  await expect(app.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  await expectClickable(app, 'players');
  await app.getByRole('combobox', { name: t('common.level') }).click();
  await expectClickable(app, 'level filter', '[role="listbox"]');
  await app.keyboard.press('Escape');
  await app.getByRole('table').getByRole('row').nth(1).getByRole('link').click();
  await expect(
    app.getByRole('table', { name: t('backoffice.players.signalBreakdown') }),
  ).toBeVisible();
  await expectClickable(app, 'player detail');
  await app.getByRole('button', { name: t('backoffice.players.overrideTitle') }).click();
  await expectClickable(app, 'override dialog', '[role="dialog"]');
  await app.keyboard.press('Escape');

  await open(app, '/backoffice/decisions');
  await expect(app.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  await expectClickable(app, 'decisions');
  await app
    .getByRole('button', { name: t('backoffice.decisions.details') })
    .first()
    .click();
  await expectClickable(app, 'decision drawer', '[role="dialog"]');
  await app.keyboard.press('Escape');

  for (const [path, table] of [
    ['/backoffice/operations', t('backoffice.operations.latencyByStage')],
    ['/backoffice/rules', t('backoffice.rules.history')],
  ] as const) {
    await open(app, path);
    await expect(app.getByRole('table', { name: table })).toBeVisible();
    await expectClickable(app, path);
  }
  await expectNoViolations(app);

  await app.setViewportSize({ width: 390, height: 844 });
  await open(app, '/backoffice');
  await expectClickable(app, 'back office on a phone');
});
