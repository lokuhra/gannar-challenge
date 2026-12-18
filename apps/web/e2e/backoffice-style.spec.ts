import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, open, runSimulator, signIn, test } from './support';

// T53: every back office page in GANNAR style, readable at 1440 and 390, with no axe violations.
// Screens go to docs/test-evidence/T53-screens (English run only; the other languages assert the same).
const OUT = path.resolve(__dirname, '../../../docs/test-evidence/T53-screens');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const;

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

/** The page never scrolls sideways: wide tables scroll inside their own panel. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  // The elements that stick out are the failure message, so a fix starts at the right place
  const wide = await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth
      ? []
      : [...document.body.querySelectorAll('*')]
          .filter(
            (node) =>
              node.getBoundingClientRect().right > window.innerWidth + 1 &&
              node.closest('.gnr-table-panel') === null,
          )
          .slice(0, 6)
          .map(
            (node) =>
              `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').slice(0, 60)}`,
          ),
  );
  expect(wide).toEqual([]);
}

type Step = (page: Page, t: (key: string) => string) => Promise<void>;

const PAGES: { name: string; login?: boolean; url: string; ready: Step }[] = [
  {
    name: '01-login',
    login: false,
    url: '/backoffice/login',
    ready: async (page, t) => {
      await expect(
        page.getByRole('button', { name: t('backoffice.login.enterAsOperator') }),
      ).toBeVisible();
    },
  },
  {
    name: '02-overview',
    url: '/backoffice',
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    },
  },
  {
    name: '03-players',
    url: '/backoffice/players',
    ready: async (page, t) => {
      await expect(
        page
          .getByRole('table', { name: t('backoffice.players.title') })
          .getByRole('row')
          .nth(1),
      ).toBeVisible();
    },
  },
  {
    name: '04-player-detail',
    url: '/backoffice/players',
    ready: async (page, t) => {
      await page
        .getByRole('table', { name: t('backoffice.players.title') })
        .getByRole('row')
        .nth(1)
        .getByRole('link')
        .click();
      await expect(
        page.getByRole('table', { name: t('backoffice.players.signalBreakdown') }),
      ).toBeVisible();
    },
  },
  {
    name: '05-decisions',
    url: '/backoffice/decisions',
    ready: async (page) => {
      await expect(page.getByRole('table').getByRole('row').nth(1)).toBeVisible();
    },
  },
  {
    name: '06-decision-explanation',
    url: '/backoffice/decisions',
    ready: async (page, t) => {
      await page
        .getByRole('button', { name: t('backoffice.decisions.details') })
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: '07-rules-and-history',
    url: '/backoffice/rules',
    ready: async (page, t) => {
      await expect(
        page.getByRole('heading', { name: t('backoffice.rules.history') }),
      ).toBeVisible();
    },
  },
];

test.beforeAll(() => {
  // A fresh seed per language project: the same seed on the same database would only replay
  runSimulator(1000 + Math.floor(Math.random() * 90_000));
});

for (const size of SIZES) {
  for (const entry of PAGES) {
    test(`back office ${entry.name} at ${size.name}: GANNAR chrome, no sideways scroll, axe clean`, async ({
      app,
      t,
      uiLocale,
    }) => {
      await app.setViewportSize({ width: size.width, height: size.height });
      if (entry.login !== false) await signIn(app, t, 'operator');
      await open(app, entry.url);
      await entry.ready(app, t);
      await app.waitForLoadState('networkidle');
      // GANNAR chrome: the wordmark in the header and the brand font on the body
      if (!entry.name.includes('explanation')) {
        await expect(app.getByRole('img', { name: /gannar/i }).first()).toBeVisible();
      }
      expect(await app.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(
        /montserrat/i,
      );
      await expectNoSidewaysScroll(app);
      await expectNoViolations(app);
      if (uiLocale === 'en') {
        await app.screenshot({
          path: path.join(OUT, `${entry.name}-${size.name}.png`),
          fullPage: true,
        });
      }
    });
  }
}
