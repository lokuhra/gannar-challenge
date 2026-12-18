// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'packages', 'ui', 'src', 'styles.css'),
  'utf8',
);

const CLICKABLE = [
  'button',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="tab"]',
  'a[href]',
  'summary',
  'label[for]',
  'select',
];

describe('cursor on clickable elements (T41e)', () => {
  it('base layer gives every clickable element cursor: pointer', () => {
    const rule = /@layer base\s*\{[^]*?\{\s*cursor:\s*pointer;?\s*\}/.exec(CSS)?.[0] ?? '';
    for (const selector of CLICKABLE) expect(rule).toContain(selector.replaceAll('"', "'"));
  });

  it('disabled controls get not-allowed', () => {
    expect(CSS).toMatch(/:disabled[^{]*\{[^}]*cursor:\s*not-allowed/);
    expect(CSS).toMatch(/\[aria-disabled=['"]?true['"]?\][^{]*\{[^}]*cursor:\s*not-allowed/);
  });
});
