import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { SideMenu } from '../components/side-menu';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');
const ICONS = resolve(__dirname, '../../../design/gannar/icons');
// design/gannar/icons is not part of the public copy: the exact-match tests run only where the folder exists
const itWithIcons = existsSync(ICONS) ? it : it.skip;

function designNode(file: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = readFileSync(resolve(ICONS, file), 'utf8').trim();
  const node = holder.firstElementChild;
  if (!node) throw new Error(`${file} is empty`);
  return node;
}

function renderMenu(): void {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <SideMenu />
    </NextIntlClientProvider>,
  );
}

describe('side menu uses the owner icons and item spec (T48c, design/gannar/reference/sidebar-items.md; the folder is not part of the public copy)', () => {
  itWithIcons('the Sports group renders exactly design/gannar/icons/sports.svg', () => {
    renderMenu();
    const group = screen.getByRole('button', { name: new RegExp(en.menu.sports) });
    expect(group.querySelector('svg')?.outerHTML).toBe(designNode('sports.svg').outerHTML);
  });

  itWithIcons('the Football item renders exactly design/gannar/icons/football.svg', () => {
    renderMenu();
    const item = screen.getByRole('link', { name: en.menu.football });
    // outerHTML: jsdom gives a parsed xmlns attribute another namespace than React's, the markup is identical
    expect(item.querySelector('svg')?.outerHTML).toBe(designNode('football.svg').outerHTML);
  });

  it('the group is one button (aria-expanded, aria-controls) with a boxed chevron that rotates -90deg when open', async () => {
    renderMenu();
    const group = screen.getByRole('button', { name: new RegExp(en.menu.sports) });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(group).toHaveAttribute('aria-controls', 'side-menu-sports');
    const box = group.querySelector('[data-chevron-box]');
    expect(box).not.toBeNull();
    const chevron = box?.querySelector('svg');
    expect(chevron?.getAttribute('viewBox')).toBe('0 0 10 15');
    expect(chevron?.querySelector('path')?.getAttribute('d')).toBe('m1.257 13.258 6.589-6-6.59-6');
    expect(chevron?.getAttribute('class')).toContain('-rotate-90');
    await userEvent.click(group);
    expect(group).toHaveAttribute('aria-expanded', 'false');
    expect(box?.querySelector('svg')?.getAttribute('class')).not.toContain('-rotate-90');
  });

  it('the shine sweep is switched off under prefers-reduced-motion', () => {
    renderMenu();
    const group = screen.getByRole('button', { name: new RegExp(en.menu.sports) });
    const shine = group.querySelector('[data-shine]');
    expect(shine).not.toBeNull();
    expect(shine?.getAttribute('aria-hidden')).toBe('true');
    expect(shine?.getAttribute('class')).toContain('motion-reduce:hidden');
  });

  it('the Football item has the spec hover colour and text colours', () => {
    renderMenu();
    const item = screen.getByRole('link', { name: en.menu.football });
    expect(item.className).toContain('hover:bg-[#283152]');
    expect(item.className).toContain('text-[#B5B4CE]');
  });
});
