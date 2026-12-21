/**
 * Silent draft of the 5-minute video (T154): walks the app scenes of docs/video-script.md (2 to 5) on a LOCAL stack
 * and records ONE webm at 1280x720 with deliberate pauses, so a narrator can talk over it. Never point it at the
 * public demo: it bets, settles, publishes a rule set (and restores it) and starts a simulation.
 *
 * Run from the repo root, through the container toolchain (the stack: infra/dev web profile, see its header):
 *   scripts\pnpm.cmd --filter web video http://gannar.localhost:8080 --map-host=gannar.localhost=host.docker.internal
 *
 * Settings (flag, or the upper-case environment variable when the process sees it):
 *   first bare argument / BASE_URL   stack origin; the back office is the same origin, path /backoffice (required)
 *   --locale=          en (default) or es; the UI language of the take
 *   --player=          demo account (default player1)
 *   --player-password= default player-demo
 *   --pace=            multiplies every pause and scene budget, default 1 (1.8 leaves room for a voice-over)
 *   --sim-seconds=     simulator duration, default 15 (the scene budget is 35 s; the script's 30 s run is cut in editing)
 *   --map-host=        name=target: resolve a name to another host (cookies are Secure, see conventions/09 and T82)
 *   --out-dir=         default <repo>/docs/video: writes draft-<locale>.webm and draft-<locale>.cues.md
 *
 * Exit code 1 when a scene fails or a scene runs over its budget. Self-contained on purpose (Playwright and the
 * message catalogs only).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect, type Locator, type Page } from '@playwright/test';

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
  console.error('BASE_URL is required: the local stack origin as first argument');
  process.exit(2);
}
if (/sealwise\.org/.test(BASE_URL)) {
  console.error('Refusing to record against the public demo: use a local stack (T154).');
  process.exit(2);
}
const PLAYER = setting('player', 'PLAYER', 'player1');
const PLAYER_PASSWORD = setting('player-password', 'PLAYER_PASSWORD', 'player-demo');
const LOCALE = setting('locale', 'LOCALE', 'en');
const SIM_SECONDS = Number(setting('sim-seconds', 'SIM_SECONDS', '15'));
const ROOT = path.resolve(import.meta.dirname, '../../../..');
const OUT_DIR = setting('out-dir', 'OUT_DIR', path.join(ROOT, 'docs/video'));
const MAP_HOST = setting('map-host', 'MAP_HOST', '');
/** Stretches every narration pause (and the scene budgets with them), for a take to be voiced over. */
const PACE = Number(setting('pace', 'PACE', '1'));

// The UI texts come from the message catalogs, so the Spanish take needs no second list of strings.
type Json = { [key: string]: Json | string };
function catalog(locale: string): Json {
  return JSON.parse(
    readFileSync(path.join(ROOT, `packages/i18n/messages/${locale}.json`), 'utf8'),
  ) as Json;
}
const messages = catalog(LOCALE);
function t(dotted: string): string {
  let node: Json | string | undefined = messages;
  for (const part of dotted.split('.')) {
    node = typeof node === 'object' ? node[part] : undefined;
  }
  if (typeof node !== 'string') throw new Error(`missing message ${dotted} in ${LOCALE}`);
  return node;
}

/** Where each text lives in the catalogs (looked up once, so a renamed key fails fast and loudly). */
const TEXT = {
  username: t('playerLogin.username'),
  password: t('playerLogin.password'),
  submit: t('playerLogin.submit'),
  myBets: t('slip.tabMyBets'),
  place: t('slip.place'),
  stake: t('slip.stakeLabel'),
  accepted: t('player.betAccepted'),
  rejected: t('player.betRejected'),
  unchanged: t('player.balanceUnchanged'),
  finish: t('player.finishMatch'),
  noOpen: t('player.noOpenBets'),
  enterOperator: t('backoffice.login.enterAsOperator'),
  onlyRisky: t('backoffice.players.onlyRisky'),
  playersTitle: t('backoffice.players.title'),
  signalBreakdown: t('backoffice.players.signalBreakdown'),
  decision: t('backoffice.decisions.decision'),
  rejectedOption: t('decision.REJECTED'),
  explanation: t('backoffice.decisions.details'),
  limitChecks: t('backoffice.decisions.limitChecks'),
  maxStake: t('backoffice.rules.limit.maxStake'),
  base: t('backoffice.rules.base'),
  liveField: t('backoffice.rules.live'),
  reason: t('backoffice.rules.reasonLabel'),
  publish: t('backoffice.rules.save'),
  published: t('backoffice.rules.saved'),
  history: t('backoffice.rules.history'),
  operations: t('nav.operations'),
  opsTitle: t('backoffice.operations.title'),
  rate: t('backoffice.simulation.rate'),
  duration: t('backoffice.simulation.duration'),
  players: t('backoffice.simulation.players'),
  chaos: t('backoffice.simulation.chaos').split(' (')[0] ?? '',
  start: t('backoffice.simulation.start'),
  reconciliation: t('backoffice.simulation.reconciliationOk'),
  overview: t('nav.overview'),
};

interface Cue {
  scene: string;
  step: string;
  at: number;
}
const cues: Cue[] = [];
const sceneEnds: {
  scene: string;
  budget: number;
  seconds: number;
  ok: boolean;
  error: string | undefined;
}[] = [];
let videoStart = performance.now();
const elapsed = (): number => (performance.now() - videoStart) / 1000;

mkdirSync(OUT_DIR, { recursive: true });

/** A visible dot that follows the pointer (a recorded video has no cursor, and the narrator points with it). */
const CURSOR_SCRIPT = `
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(255,214,0,.85);border:2px solid #111;left:-50px;top:-50px;transition:left .02s,top .02s';
    document.documentElement.appendChild(dot);
    addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
  });
`;

/** The deliberate pause: this is the time the narrator talks. */
async function hold(page: Page, seconds: number): Promise<void> {
  await page.waitForTimeout(seconds * PACE * 1000);
}

function cue(scene: string, step: string): void {
  cues.push({ scene, step, at: elapsed() });
}

async function hydrated(page: Page): Promise<void> {
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
}

async function open(page: Page, pathname: string): Promise<void> {
  await page.goto(`${BASE_URL}${pathname}`);
  await hydrated(page);
}

/** Move the visible pointer to the element, then click it: the viewer sees where the click lands. */
async function press(page: Page, target: Locator, pause = 0.6): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await hold(page, pause);
  await target.click();
}

function oddsButtons(page: Page): Locator {
  return page.locator('button[aria-pressed]:enabled').filter({ hasText: /\d[.,]\d\d$/ });
}

async function typeSlowly(page: Page, field: Locator, value: string): Promise<void> {
  await press(page, field, 0.3);
  await field.fill('');
  await field.pressSequentially(value, { delay: 140 });
}

async function placeBet(page: Page, stake: string): Promise<void> {
  await typeSlowly(page, page.getByLabel(TEXT.stake, { exact: true }), stake);
  await hold(page, 0.8);
  await press(page, page.getByRole('button', { name: TEXT.place }));
}

async function scene(
  name: string,
  baseBudgetSeconds: number,
  body: () => Promise<void>,
): Promise<void> {
  const budgetSeconds = Math.round(baseBudgetSeconds * PACE);
  const started = elapsed();
  cue(name, 'start');
  let error: string | undefined;
  try {
    await body();
  } catch (caught) {
    error = caught instanceof Error ? (caught.message.split('\n')[0] ?? 'failed') : String(caught);
  }
  const seconds = elapsed() - started;
  const ok = error === undefined && seconds <= budgetSeconds;
  sceneEnds.push({ scene: name, budget: budgetSeconds, seconds, ok, error });
  console.log(
    `${ok ? ' ok ' : 'FAIL'}  ${name.padEnd(34)} ${seconds.toFixed(1).padStart(6)} s of ${String(budgetSeconds)} s${error ? `  ${error}` : ''}`,
  );
}

const mapping = MAP_HOST.split('=');
const browser = await chromium.launch({
  args:
    mapping.length === 2
      ? [`--host-resolver-rules=MAP ${mapping[0] ?? ''} ${mapping[1] ?? ''}`]
      : [],
});
const size = { width: 1280, height: 720 };
const context = await browser.newContext({
  viewport: size,
  deviceScaleFactor: 1,
  recordVideo: { dir: path.join(OUT_DIR, '.raw'), size },
});
await context.addCookies([{ name: 'gannar-locale', value: LOCALE, url: BASE_URL }]);
await context.addInitScript(CURSOR_SCRIPT);
const page = await context.newPage();
videoStart = performance.now();
console.log(`Recording ${BASE_URL}, player ${PLAYER}, ${LOCALE}, 1280x720\n`);

// Log in first (not a scene of the script: the narrator starts on the already open list), outside the budgets.
await open(page, '/login');
await page.getByRole('button', { name: PLAYER, exact: true }).click();
await page.getByLabel(TEXT.username, { exact: true }).fill(PLAYER);
await page.getByLabel(TEXT.password, { exact: true }).fill(PLAYER_PASSWORD);
await page.getByRole('button', { name: TEXT.submit }).click();
await page.waitForURL((url) => !url.pathname.startsWith('/login'));
await hydrated(page);

// Scene 2: a bet from the front (0:30-1:10, 40 s)
await scene('2-bet-from-the-front', 40, async () => {
  await open(page, '/upcoming');
  await oddsButtons(page).first().waitFor();
  cue('2-bet-from-the-front', 'the list of matches');
  await hold(page, 3);
  // Second card on: the first one is the one scene 3 bets on. Finishing a match closes it for this player, so a
  // take repeated on the same stack finds that match closed: the bet is rejected and the next card is tried.
  for (let card = 1; ; card += 1) {
    if (card > 1) {
      await open(page, '/upcoming');
      await oddsButtons(page).first().waitFor();
    }
    await press(page, page.getByRole('article').nth(card).getByRole('link').first());
    await page.waitForURL('**/match/*');
    await hydrated(page);
    await hold(page, 2);
    cue('2-bet-from-the-front', 'pick an odd');
    await press(
      page,
      page
        .getByRole('region')
        .first()
        .getByRole('button', { name: /\d[.,]\d\d$/ })
        .first(),
    );
    await hold(page, 1.5);
    cue('2-bet-from-the-front', 'stake 20, place the bet');
    await placeBet(page, '20');
    const outcome = await Promise.race([
      page
        .getByRole('status')
        .filter({ hasText: TEXT.accepted })
        .waitFor()
        .then(() => true),
      page
        .getByRole('alert')
        .filter({ hasText: TEXT.rejected })
        .waitFor()
        .then(() => false),
    ]);
    if (outcome) break;
    if (card >= 4) throw new Error('no match accepted the bet of 20');
  }
  cue('2-bet-from-the-front', 'bet accepted, the balance dropped by 20.00');
  await hold(page, 4);
  await press(page, page.getByRole('tab', { name: TEXT.myBets }));
  await hold(page, 2.5);
  cue('2-bet-from-the-front', 'finish the match, the bet settles');
  await press(page, page.getByRole('button', { name: TEXT.finish }));
  await page.getByText(TEXT.noOpen).waitFor();
  await hold(page, 3.5);
});

// Scene 3: a rejection with the balance intact (1:10-1:35, 25 s)
await scene('3-rejection-balance-intact', 25, async () => {
  await open(page, '/upcoming');
  await oddsButtons(page).first().waitFor();
  await hold(page, 2);
  cue('3-rejection-balance-intact', 'pick an odd, point at the balance');
  await press(page, oddsButtons(page).first());
  await hold(page, 2.5);
  cue('3-rejection-balance-intact', 'stake 900, place the bet');
  await placeBet(page, '900');
  await page.getByRole('alert').filter({ hasText: TEXT.rejected }).waitFor();
  cue('3-rejection-balance-intact', 'rejected with its reason, balance not changed');
  await page.getByText(TEXT.unchanged).waitFor();
  await hold(page, 6);
});

// Scene 4: simulator activity (1:35-2:10, 35 s)
await scene('4-simulator-activity', 35, async () => {
  await open(page, '/backoffice/login');
  cue('4-simulator-activity', 'enter as operator');
  await hold(page, 1);
  await press(page, page.getByRole('button', { name: TEXT.enterOperator }));
  await page.waitForURL('**/backoffice');
  await page.getByRole('heading', { name: TEXT.overview, level: 1 }).waitFor();
  await hold(page, 1.5);
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: TEXT.start }) });
  await form.scrollIntoViewIfNeeded();
  await hold(page, 1);
  cue('4-simulator-activity', 'rate 50, duration, players 60, chaos on');
  await typeSlowly(page, form.getByLabel(TEXT.rate), '50');
  await typeSlowly(page, form.getByLabel(TEXT.duration), String(SIM_SECONDS));
  await typeSlowly(page, form.getByLabel(TEXT.players, { exact: true }), '60');
  await press(page, form.getByLabel(TEXT.chaos), 0.4);
  await form.getByLabel(TEXT.chaos).check();
  cue('4-simulator-activity', 'start the simulation');
  const startButton = form.getByRole('button', { name: TEXT.start });
  await press(page, startButton);
  // The previous take leaves its result on the page: wait for THIS run to start and end before the result counts.
  await expect(startButton).toBeDisabled();
  cue('4-simulator-activity', 'requests sent and live decisions');
  await expect(startButton).toBeEnabled({ timeout: (SIM_SECONDS + 60) * 1000 });
  await form.getByText(TEXT.reconciliation).waitFor({ timeout: (SIM_SECONDS + 60) * 1000 });
  cue('4-simulator-activity', 'reconciliation: balances match');
  await hold(page, 3);
});

async function publishMaxStake(base: string, live: string, reason: string): Promise<void> {
  await open(page, '/backoffice/rules');
  const group = page.getByRole('group', { name: TEXT.maxStake });
  await group.scrollIntoViewIfNeeded();
  await hold(page, 1.5);
  await typeSlowly(page, group.getByLabel(TEXT.base, { exact: true }), base);
  await typeSlowly(page, group.getByLabel(TEXT.liveField, { exact: true }), live);
  await typeSlowly(page, page.getByLabel(TEXT.reason), reason);
  await hold(page, 1);
  await press(page, page.getByRole('button', { name: TEXT.publish }));
  await page.getByRole('status').filter({ hasText: TEXT.published }).waitFor();
}

// Scene 5: why a player is risky, live rule change (2:10-3:25, 75 s)
const state = { ruleChanged: false };
await scene('5-risky-player-and-rule-change', 75, async () => {
  await open(page, '/backoffice/players');
  cue('5-risky-player-and-rule-change', 'only risky players');
  await hold(page, 1.5);
  await press(page, page.getByLabel(TEXT.onlyRisky));
  await hold(page, 2);
  const table = page.getByRole('table', { name: TEXT.playersTitle });
  await press(page, table.getByRole('row').nth(1).getByRole('link'));
  await page.getByRole('table', { name: TEXT.signalBreakdown }).waitFor();
  cue('5-risky-player-and-rule-change', 'signal breakdown, effective limits, level history');
  await hold(page, 5);
  await page.mouse.wheel(0, 500);
  await hold(page, 4);

  await open(page, '/backoffice/decisions');
  await press(page, page.getByRole('combobox', { name: TEXT.decision }));
  await press(page, page.getByRole('option', { name: TEXT.rejectedOption }), 0.4);
  await hold(page, 1.5);
  cue('5-risky-player-and-rule-change', 'a rejected decision and its explanation');
  await press(page, page.getByRole('button', { name: TEXT.explanation }).first());
  await page.getByText(TEXT.limitChecks).first().waitFor();
  await hold(page, 6);

  cue('5-risky-player-and-rule-change', 'lower the maximum stake to 50.00 with a reason');
  state.ruleChanged = true; // set first: a failure after the click must still restore the baseline
  await publishMaxStake('50.00', '50.00', 'Demo: lower the stake cap');
  await hold(page, 2);

  cue('5-risky-player-and-rule-change', 'front: stake 100 is rejected by the new rule');
  await open(page, '/upcoming');
  await oddsButtons(page).first().waitFor();
  await press(page, oddsButtons(page).first());
  await placeBet(page, '100');
  await page.getByRole('alert').filter({ hasText: TEXT.rejected }).waitFor();
  await hold(page, 3.5);

  cue('5-risky-player-and-rule-change', 'rules history, restore the baseline');
  await publishMaxStake('500.00', '250.00', 'Demo: restore the baseline');
  state.ruleChanged = false;
  await page.getByRole('table', { name: TEXT.history }).scrollIntoViewIfNeeded();
  await hold(page, 3);

  cue('5-risky-player-and-rule-change', 'operations');
  await press(page, page.getByRole('link', { name: TEXT.operations }).first());
  await page.getByRole('heading', { name: TEXT.opsTitle }).waitFor();
  await hold(page, 5);
});

if (state.ruleChanged) {
  // A scene failed between the lower and the restore: leave the stack at the baseline anyway.
  await publishMaxStake('500.00', '250.00', 'Demo: restore the baseline').catch(() => undefined);
}
const total = elapsed();
const video = page.video();
await context.close();
const target = path.join(OUT_DIR, `draft-${LOCALE}.webm`);
await video?.saveAs(target);
await video?.delete();
await browser.close();
rmSync(path.join(OUT_DIR, '.raw'), { recursive: true, force: true });

const lines = [
  `# Cue sheet of draft-${LOCALE}.webm`,
  '',
  `Generated by \`apps/web/e2e/video/record.ts\` (T154). Seconds are from the start of the recording (${total.toFixed(0)} s in total); the narrator speaks over the step named in each row.`,
  '',
  '| At | Scene | Step |',
  '|---|---|---|',
  ...cues.map((c) => {
    const m = Math.floor(c.at / 60);
    const s = Math.floor(c.at % 60);
    return `| ${String(m)}:${String(s).padStart(2, '0')} | ${c.scene} | ${c.step} |`;
  }),
  '',
  '| Scene | Seconds | Budget |',
  '|---|---|---|',
  ...sceneEnds.map((s) => `| ${s.scene} | ${s.seconds.toFixed(1)} | ${String(s.budget)} |`),
  '',
];
writeFileSync(path.join(OUT_DIR, `draft-${LOCALE}.cues.md`), lines.join('\n'));

const failed = sceneEnds.filter((s) => !s.ok);
console.log(`\nVideo ${target}, ${total.toFixed(0)} s in total (the full script limit is 300 s).`);
console.log(`${String(sceneEnds.length - failed.length)}/${String(sceneEnds.length)} scenes ok.`);
process.exit(failed.length === 0 ? 0 : 1);
