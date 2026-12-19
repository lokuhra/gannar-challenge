import { screen, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { RulesPage } from '../../features/backoffice/rules-page';
import { failure, mockBackoffice, ok } from './mock-api';
import { OPERATOR, VIEWER, ruleChange, ruleSetVersion } from './fixtures';
import { renderPage } from './render';

const messages = getMessages('en');
const t = messages.backoffice.rules;

afterEach(() => {
  vi.unstubAllGlobals();
});

function routes(role = OPERATOR): Parameters<typeof mockBackoffice>[0] {
  return {
    'GET /auth/me': () => ok('me', role),
    'GET /rules/active': () => ok('getActiveRuleSet', ruleSetVersion()),
    'GET /rules/history': () =>
      ok('listRuleChanges', {
        items: [
          ruleChange(),
          ruleChange({
            changeId: '6a3c2c1e-9d2a-4b53-9a52-0a4d6c2d9e12',
            kind: 'LEVEL_OVERRIDE_SET',
            actor: 'operator',
            reason: 'Manual review',
            playerId: 'P-risky',
            fromVersion: null,
            toVersion: null,
            diff: [{ path: 'level', before: 'HIGH', after: 'BLOCKED' }],
          }),
        ],
        nextCursor: null,
      }),
  };
}

function group(name: string): BoundFunctions<typeof queries> {
  return within(screen.getByRole('group', { name }));
}

async function editMaxStake(value: string): Promise<void> {
  const field = group(t.limit.maxStake).getByLabelText(t.base);
  await userEvent.clear(field);
  await userEvent.type(field, value);
}

describe('RulesPage editor (CA-5)', () => {
  it('shows the active rule set in a form built from the schema', async () => {
    mockBackoffice(routes());
    renderPage(<RulesPage />);
    expect(await screen.findByText(t.activeVersion.replace('{version}', '4'))).toBeInTheDocument();
    await screen.findByLabelText(t.reasonLabel);
    expect(group(t.limit.maxStake).getByLabelText(t.base)).toHaveValue('100.00');
    expect(group(t.limit.maxStake).getByLabelText(t.live)).toHaveValue('50.00');
    expect(group(t.limit.minStake).getByLabelText(t.live)).toHaveValue('');
    // An empty live limit says what empty means instead of looking unfinished (T71)
    expect(group(t.limit.minStake).getByLabelText(t.live)).toHaveAttribute(
      'placeholder',
      t.liveEmpty,
    );
    expect(screen.getByLabelText(t.levelMultiplier.replace('{level}', 'Medium'))).toHaveValue(
      '0.5',
    );
    expect(screen.getByLabelText(t.levelThreshold.replace('{level}', 'High'))).toHaveValue('60');
    expect(group(messages.signal.LONGSHOT_ACCA).getByLabelText(t.enabled)).not.toBeChecked();
    expect(screen.getByLabelText(t.cooldown)).toHaveValue('600');
  });
});

describe('RulesPage publishing (CA-5)', () => {
  it('requires a reason before it publishes anything', async () => {
    const api = mockBackoffice(routes());
    renderPage(<RulesPage />);
    await screen.findByLabelText(t.reasonLabel);
    await editMaxStake('80.00');
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    expect(await screen.findByText(t.reasonRequired)).toBeInTheDocument();
    expect(api.callsTo('POST', '/rules')).toHaveLength(0);
  });

  it('publishes the edited rules with the base version and the reason, then shows success', async () => {
    const next = ruleSetVersion({ version: 5 });
    const api = mockBackoffice({
      ...routes(),
      'POST /rules': () => ok('publishRuleSet', next, 201),
    });
    renderPage(<RulesPage />);
    await screen.findByLabelText(t.reasonLabel);
    await editMaxStake('80.00');
    await userEvent.type(screen.getByLabelText(t.reasonLabel), 'Tighten the cap');
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    await vi.waitFor(() => {
      expect(api.callsTo('POST', '/rules')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/rules')[0]?.body as {
      baseVersion: number;
      reason: string;
      rules: { limits: { maxStake: { base: string; live?: string }; minStake: object } };
    };
    expect(body.baseVersion).toBe(4);
    expect(body.reason).toBe('Tighten the cap');
    expect(body.rules.limits.maxStake).toEqual({ base: '80.00', live: '50.00' });
    expect(body.rules.limits.minStake).toEqual({ base: '1.00' });
    expect(await screen.findByRole('status')).toHaveTextContent(t.saved);
  });
});

describe('RulesPage validation and stale versions (CA-5)', () => {
  it('flags an invalid field locally and does not call the API', async () => {
    const api = mockBackoffice(routes());
    renderPage(<RulesPage />);
    const field = await screen.findByLabelText(t.levelMultiplier.replace('{level}', 'Low'));
    await userEvent.clear(field);
    await userEvent.type(field, '2');
    await userEvent.type(screen.getByLabelText(t.reasonLabel), 'Because I can');
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    expect(field).toHaveAccessibleDescription(t.fieldInvalid);
    expect(field).toBeInvalid();
    expect(api.callsTo('POST', '/rules')).toHaveLength(0);
  });

  it('maps API field errors (400) to the field they name', async () => {
    mockBackoffice({
      ...routes(),
      'POST /rules': () =>
        failure('publishRuleSet', 400, 'RULESET_INVALID', [
          { path: 'rules.limits.maxStake.base', issue: 'must be at least the minimum stake' },
        ]),
    });
    renderPage(<RulesPage />);
    await screen.findByLabelText(t.reasonLabel);
    await editMaxStake('0.50');
    await userEvent.type(screen.getByLabelText(t.reasonLabel), 'Test invalid');
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    const field = group(t.limit.maxStake).getByLabelText(t.base);
    await vi.waitFor(() => {
      expect(field).toBeInvalid();
    });
    expect(field).toHaveAccessibleDescription(/must be at least the minimum stake/);
  });

  it('handles a stale version (409): explains, and reloads the current rules on demand', async () => {
    let active = ruleSetVersion();
    const api = mockBackoffice({
      ...routes(),
      'GET /rules/active': () => ok('getActiveRuleSet', active),
      'POST /rules': () => failure('publishRuleSet', 409, 'RULESET_STALE'),
    });
    renderPage(<RulesPage />);
    await screen.findByLabelText(t.reasonLabel);
    await editMaxStake('80.00');
    await userEvent.type(screen.getByLabelText(t.reasonLabel), 'Tighten the cap');
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.stale);
    const newer = ruleSetVersion({ version: 5 });
    newer.rules.limits.maxStake = { base: '70.00' };
    active = newer;
    await userEvent.click(screen.getByRole('button', { name: t.reload }));
    await vi.waitFor(() => {
      expect(group(t.limit.maxStake).getByLabelText(t.base)).toHaveValue('70.00');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(api.callsTo('GET', '/rules/active').length).toBeGreaterThanOrEqual(2);
  });
});

describe('RulesPage history (CA-5)', () => {
  it('lists each change with author, reason, version and the field diff', async () => {
    mockBackoffice(routes());
    renderPage(<RulesPage />);
    const table = within(await screen.findByRole('table', { name: t.history }));
    const published = within(table.getByText('Tighten stake cap').closest('tr') as HTMLElement);
    expect(published.getByText('operator')).toBeInTheDocument();
    expect(published.getByText(messages.ruleChange.RULESET_PUBLISHED)).toBeInTheDocument();
    expect(published.getByText(/3.*4/)).toBeInTheDocument();
    expect(published.getByText('limits.maxStake.base')).toBeInTheDocument();
    expect(published.getByText('200.00')).toBeInTheDocument();
    expect(published.getByText('100.00')).toBeInTheDocument();
    const override = within(table.getByText('Manual review').closest('tr') as HTMLElement);
    expect(override.getByText(messages.ruleChange.LEVEL_OVERRIDE_SET)).toBeInTheDocument();
    expect(override.getByText('P-risky')).toBeInTheDocument();
  });
});

describe('RulesPage as viewer (CA-6)', () => {
  it('shows the values but no edit controls', async () => {
    mockBackoffice(routes(VIEWER));
    renderPage(<RulesPage />);
    expect(await screen.findByText(t.readOnly)).toBeInTheDocument();
    expect(group(t.limit.maxStake).getByText('100.00')).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: t.save })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(t.reasonLabel)).not.toBeInTheDocument();
  });

  it('shows no edit controls while the role is still unknown (deny by default)', async () => {
    mockBackoffice({
      ...routes(),
      'GET /auth/me': () => new Response(null, { status: 500 }),
    });
    renderPage(<RulesPage />);
    await screen.findByRole('table', { name: t.history });
    expect(screen.queryByRole('button', { name: t.save })).not.toBeInTheDocument();
  });
});
