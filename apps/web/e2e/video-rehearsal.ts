/**
 * Video rehearsal (T72): walks the scenes of docs/video-script.md against a running stack, prints how long each
 * scene takes and saves one screenshot per scene. It is NOT part of the normal e2e run (its name has no `.spec`).
 *
 * Run it on demand, from the repo root, through the container toolchain:
 *   scripts\pnpm.cmd --filter web rehearsal https://gannar.sealwise.org --player=player2
 *
 * Settings (flag, or the upper-case environment variable when the process sees it):
 *   first bare argument / BASE_URL   player front, e.g. https://gannar.sealwise.org (required)
 *   --backoffice-url=  back office origin when it is a different host (default: BASE_URL, path /backoffice)
 *   --player=          demo account (default player1; the five accounts are shared, use player2..player5 if dirty)
 *   --player-password= default player-demo
 *   --locale=          en (default; the video is recorded in one language)
 *   --sim-seconds=     simulator duration, default 30 (the video value)
 *   --map-host=        name=target, resolves a name to another host (local stack from the container, see below)
 *   --out-dir=         screenshots folder, default <repo>/docs/test-evidence/video-rehearsal
 *
 * It really bets, settles, publishes a rule set (and restores it) and starts a simulation: run it on a stack where
 * that is fine (the demo stack). Each scene is independent: a failed scene is reported and the walk goes on.
 * Self-contained on purpose (Playwright only): it never imports the spec helpers.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Locator, type Page } from '@playwright/test';

/**
 * Settings come from the environment or from the command line (`--player=player2`, first bare argument = BASE_URL):
 * scripts\pnpm.cmd runs the toolchain in a container that does not pass the host environment through, so the
 * command line is the way that works there.
 */
const flags = new Map<string, string>();
let bareUrl = '';
for (const arg of process.argv.slice(2)) {
  const match = /^--([a-z-]+)=(.*)$/.exec(arg);
  if (match?.[1] !== undefined) flags.set(match[1], match[2] ?? '');
  else if (bareUrl === '') bareUrl = arg;
}
function setting(flag: string, env: string, fallback: string): string {
  return flags.get(flag) ?? process.env[env] ?? fallback;
}

const BASE_URL = (process.env.BASE_URL ?? bareUrl).replace(/\/+$/, '');
if (BASE_URL === '') {
  console.error(
    'BASE_URL is required: BASE_URL=https://gannar.sealwise.org or the URL as first argument',
  );
  process.exit(2);
}
const BACKOFFICE_URL = setting('backoffice-url', 'BACKOFFICE_URL', BASE_URL).replace(/\/+$/, '');
const PLAYER = setting('player', 'PLAYER', 'player1');
const PLAYER_PASSWORD = setting('player-password', 'PLAYER_PASSWORD', 'player-demo');
const LOCALE = setting('locale', 'LOCALE', 'en');
const SIM_SECONDS = Number(setting('sim-seconds', 'SIM_SECONDS', '30'));
const OUT_DIR = setting(
  'out-dir',
  'OUT_DIR',
  path.resolve(import.meta.dirname, '../../../docs/test-evidence/video-rehearsal'),
);

type TextKey =
  | 'logIn'
  | 'username'
  | 'password'
  | 'submit'
  | 'openBets'
  | 'place'
  | 'stake'
  | 'accepted'
  | 'rejected'
  | 'unchanged'
  | 'finish'
  | 'noOpen'
  | 'enterOperator'
  | 'onlyRisky'
  | 'playersTitle'
  | 'signalBreakdown'
  | 'decision'
  | 'rejectedOption'
  | 'explanation'
  | 'limitChecks'
  | 'maxStake'
  | 'base'
  | 'liveField'
  | 'reason'
  | 'publish'
  | 'published'
  | 'history'
  | 'operations'
  | 'opsTitle'
  | 'rate'
  | 'duration'
  | 'players'
  | 'chaos'
  | 'start'
  | 'reconciliation'
  | 'overview';
type Texts = Record<TextKey, string>;

/** Texts of the UI in English (the language of the script). Other locales: add an entry to CATALOG. */
const CATALOG: Record<string, Texts | undefined> = {
  en: {
    logIn: 'Log in',
    username: 'Username',
    password: 'Password',
    submit: 'Log in',
    openBets: 'My bets',
    place: 'Place bet',
    stake: 'Stake',
    accepted: 'Bet accepted',
    rejected: 'Bet rejected',
    unchanged: 'Your balance was not changed',
    finish: 'Finish match',
    noOpen: 'No open bets',
    enterOperator: 'Enter as operator',
    onlyRisky: 'Only risky players',
    playersTitle: 'Players',
    signalBreakdown: 'Signal breakdown',
    decision: 'Decision',
    rejectedOption: 'Rejected',
    explanation: 'View explanation',
    limitChecks: 'Limit checks',
    maxStake: 'Maximum stake',
    base: 'Base',
    liveField: 'Live',
    reason: 'Reason for the change',
    publish: 'Publish rule set',
    published: 'Rule set published',
    history: 'History',
    operations: 'Operations',
    opsTitle: 'Live operations',
    rate: 'Requests per second',
    duration: 'Duration (seconds)',
    players: 'Players',
    chaos: 'Chaos mode',
    start: 'Start simulation',
    reconciliation: 'Balances match',
    overview: 'Overview',
  },
};
const catalog = CATALOG[LOCALE];
if (catalog === undefined) {
  console.error(
    `LOCALE ${LOCALE} has no texts in this script yet (only en); the video is recorded in en.`,
  );
  process.exit(2);
}
const TEXT: Texts = catalog;

interface SceneResult {
  name: string;
  seconds: number;
  ok: boolean;
  error: string | undefined;
}
const results: SceneResult[] = [];
mkdirSync(OUT_DIR, { recursive: true });

async function hydrated(page: Page): Promise<void> {
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await hydrated(page);
}

/** First enabled odds button (its name ends in a price: 1.56 or 1,56), on a list or an event page. */
function oddsButtons(page: Page): Locator {
  return page.locator('button[aria-pressed]:enabled').filter({ hasText: /\d[.,]\d\d$/ });
}

async function placeBet(page: Page, stake: string): Promise<void> {
  await page.getByLabel(TEXT.stake, { exact: true }).fill(stake);
  await page.getByRole('button', { name: TEXT.place }).click();
}

async function scene(
  page: Page,
  number: number,
  name: string,
  body: () => Promise<void>,
): Promise<void> {
  const label = `${String(number).padStart(2, '0')}-${name}`;
  const started = performance.now();
  let error: string | undefined;
  try {
    await body();
  } catch (caught) {
    error = caught instanceof Error ? (caught.message.split('\n')[0] ?? 'failed') : String(caught);
  }
  const seconds = (performance.now() - started) / 1000;
  await page
    .screenshot({ path: path.join(OUT_DIR, `${label}${error ? '-FAILED' : ''}.png`) })
    .catch(() => undefined);
  results.push({ name: label, seconds, ok: error === undefined, error });
  console.log(
    `${error ? 'FAIL' : ' ok '}  ${label.padEnd(34)} ${seconds.toFixed(1).padStart(6)} s${error ? `  ${error}` : ''}`,
  );
}

// The session cookies are Secure: Chromium stores them over plain http only for localhost and *.localhost. When the
// toolchain container reaches the host stack by another name, pass --map-host=gannar.localhost=host.docker.internal
// and use http://gannar.localhost:8080 as the URL.
const MAP_HOST = setting('map-host', 'MAP_HOST', '');
const mapping = MAP_HOST.split('=');
const browser = await chromium.launch({
  args:
    mapping.length === 2
      ? [`--host-resolver-rules=MAP ${mapping[0] ?? ''} ${mapping[1] ?? ''}`]
      : [],
});
const viewport = { width: 1920, height: 1080 };
const cookie = { name: 'gannar-locale', value: LOCALE };
const playerContext = await browser.newContext({ viewport, deviceScaleFactor: 1 });
await playerContext.addCookies([{ ...cookie, url: BASE_URL }]);
const player = await playerContext.newPage();
const staffContext = await browser.newContext({ viewport, deviceScaleFactor: 1 });
await staffContext.addCookies([{ ...cookie, url: BACKOFFICE_URL }]);
const staff = await staffContext.newPage();

console.log(
  `Rehearsal against ${BASE_URL} (back office ${BACKOFFICE_URL}), player ${PLAYER}, ${LOCALE}`,
);
console.log(`Screenshots: ${OUT_DIR}\n`);
const wallStart = performance.now();

// Scene 2: login, list, event page, a bet, My bets, finish the match (settle closes that match for this player)
await scene(player, 1, 'login', async () => {
  await open(player, `${BASE_URL}/login`);
  await player.getByRole('button', { name: PLAYER, exact: true }).click();
  await player.getByLabel(TEXT.username, { exact: true }).fill(PLAYER);
  await player.getByLabel(TEXT.password, { exact: true }).fill(PLAYER_PASSWORD);
  await player.getByRole('button', { name: TEXT.submit }).click();
  await player.waitForURL((url) => !url.pathname.startsWith('/login'));
  await hydrated(player);
});

await scene(player, 2, 'list', async () => {
  await open(player, `${BASE_URL}/upcoming`);
  await oddsButtons(player).first().waitFor();
});

let settledMatch = '';
await scene(player, 3, 'event-page-and-bet', async () => {
  // Second card: the first one is the one the next scenes bet on (a settle closes its match for this player)
  await player.getByRole('article').nth(1).getByRole('link').first().click();
  await player.waitForURL('**/match/*');
  settledMatch = player.url();
  await hydrated(player);
  await player
    .getByRole('region')
    .first()
    .getByRole('button', { name: /\d[.,]\d\d$/ })
    .first()
    .click();
  await placeBet(player, '20');
  await player.getByRole('status').filter({ hasText: TEXT.accepted }).waitFor();
});

await scene(player, 4, 'settle-my-bets', async () => {
  await player.getByRole('tab', { name: TEXT.openBets }).click();
  await player.getByRole('button', { name: TEXT.finish }).click();
  await player.getByText(TEXT.noOpen).waitFor();
});

await scene(player, 5, 'rejection-900', async () => {
  await open(player, `${BASE_URL}/upcoming`);
  await oddsButtons(player).first().click();
  await placeBet(player, '900');
  await player.getByRole('alert').filter({ hasText: TEXT.rejected }).waitFor();
  await player.getByText(TEXT.unchanged).waitFor();
});

// Scene 4-5 of the script: back office
await scene(staff, 6, 'backoffice-login-overview', async () => {
  await open(staff, `${BACKOFFICE_URL}/backoffice/login`);
  await staff.getByRole('button', { name: TEXT.enterOperator }).click();
  await staff.waitForURL('**/backoffice');
  await staff.getByRole('heading', { name: TEXT.overview, level: 1 }).waitFor();
});

await scene(staff, 7, 'simulator-run', async () => {
  const form = staff
    .locator('form')
    .filter({ has: staff.getByRole('button', { name: TEXT.start }) });
  await form.scrollIntoViewIfNeeded();
  await form.getByLabel(TEXT.rate).fill('50');
  await form.getByLabel(TEXT.duration).fill(String(SIM_SECONDS));
  await form.getByLabel(TEXT.players, { exact: true }).fill('60');
  await form.getByLabel(TEXT.chaos).check();
  await form.getByRole('button', { name: TEXT.start }).click();
  await form.getByText(TEXT.reconciliation).waitFor({ timeout: (SIM_SECONDS + 60) * 1000 });
});

await scene(staff, 8, 'players-risky', async () => {
  await open(staff, `${BACKOFFICE_URL}/backoffice/players`);
  await staff.getByLabel(TEXT.onlyRisky).check();
  const table = staff.getByRole('table', { name: TEXT.playersTitle });
  await table.getByRole('row').nth(1).getByRole('link').click();
  await staff.getByRole('table', { name: TEXT.signalBreakdown }).waitFor();
});

await scene(staff, 9, 'decision-explanation', async () => {
  await open(staff, `${BACKOFFICE_URL}/backoffice/decisions`);
  await staff.getByRole('combobox', { name: TEXT.decision }).click();
  await staff.getByRole('option', { name: TEXT.rejectedOption }).click();
  await staff.getByRole('button', { name: TEXT.explanation }).first().click();
  await staff.getByText(TEXT.limitChecks).first().waitFor();
});

async function publishMaxStake(base: string, live: string, reason: string): Promise<void> {
  await open(staff, `${BACKOFFICE_URL}/backoffice/rules`);
  const group = staff.getByRole('group', { name: TEXT.maxStake });
  await group.getByLabel(TEXT.base, { exact: true }).fill(base);
  await group.getByLabel(TEXT.liveField, { exact: true }).fill(live);
  await staff.getByLabel(TEXT.reason).fill(reason);
  await staff.getByRole('button', { name: TEXT.publish }).click();
  await staff.getByRole('status').filter({ hasText: TEXT.published }).waitFor();
}

const state = { ruleChanged: false };
await scene(staff, 10, 'rules-change', async () => {
  state.ruleChanged = true; // set first: a failure after the click must still restore the baseline
  await publishMaxStake('50.00', '50.00', 'Demo: lower the stake cap');
});

await scene(player, 11, 'rejected-by-new-rule', async () => {
  await open(player, `${BASE_URL}/upcoming`);
  await oddsButtons(player).first().click();
  await placeBet(player, '100');
  await player.getByRole('alert').filter({ hasText: TEXT.rejected }).waitFor();
});

await scene(staff, 12, 'rules-history-and-restore', async () => {
  if (state.ruleChanged) await publishMaxStake('500.00', '250.00', 'Demo: restore the baseline');
  await open(staff, `${BACKOFFICE_URL}/backoffice/rules`);
  await staff.getByRole('table', { name: TEXT.history }).waitFor();
});

await scene(staff, 13, 'operations', async () => {
  await staff.getByRole('link', { name: TEXT.operations }).first().click();
  await staff.getByRole('heading', { name: TEXT.opsTitle }).waitFor();
  await staff.waitForTimeout(5000); // the five seconds of the script
});

await browser.close();

const total = (performance.now() - wallStart) / 1000;
const failed = results.filter((r) => !r.ok);
console.log(
  `\nWall time ${total.toFixed(0)} s (the simulator run is ${String(SIM_SECONDS)} s of it; the video cuts waits).`,
);
console.log(`${String(results.length - failed.length)}/${String(results.length)} scenes ok.`);
if (settledMatch !== '') console.log(`Settled match (closed for ${PLAYER}): ${settledMatch}`);
if (state.ruleChanged)
  console.log('Rules were changed and restored to 500.00 / 250.00: check Rules > History.');
process.exit(failed.length === 0 ? 0 : 1);
