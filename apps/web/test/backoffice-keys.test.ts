import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getMessages, LOCALES } from 'i18n';

/** T53: every message key the back office pages ask for exists in en, es and pt (no raw key on screen). */
const WEB = join(import.meta.dirname, '..');
const DIRS = ['features/backoffice', 'features/auth', 'features/account', 'app/backoffice'];
const FILES = ['components/app-shell.tsx', 'components/locale-switcher.tsx'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(path) ? [path] : [];
  });
}

function lookup(messages: unknown, key: string): unknown {
  let node = messages;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  return node;
}

/** Static keys of one file: `t('a.b')`, resolved against the file's `useTranslations('ns')` namespaces. */
function staticKeys(source: string): string[][] {
  const namespaces = [...source.matchAll(/useTranslations\(\s*'([\w.]+)'\s*\)/g)].map(
    (m) => m[1] ?? '',
  );
  const keys = [...source.matchAll(/\b(?:t|common|nav)\(\s*'([\w.]+)'/g)].map((m) => m[1] ?? '');
  return keys.map((key) => [key, ...namespaces.map((ns) => `${ns}.${key}`)] as string[]);
}

const files = [
  ...DIRS.flatMap((dir) => sources(join(WEB, dir))),
  ...FILES.map((f) => join(WEB, f)),
];

describe('back office message keys', () => {
  it('finds the back office sources', () => {
    expect(files.length).toBeGreaterThan(20);
    const total = files.reduce(
      (sum, file) => sum + staticKeys(readFileSync(file, 'utf8')).length,
      0,
    );
    expect(total).toBeGreaterThan(100);
  });

  it.each(LOCALES)('every static key used by the back office exists in %s', (locale) => {
    const messages = getMessages(locale);
    const missing = files.flatMap((file) =>
      staticKeys(readFileSync(file, 'utf8'))
        .filter(
          (candidates) => !candidates.some((key) => typeof lookup(messages, key) === 'string'),
        )
        .map((candidates) => `${file.slice(WEB.length)}: ${candidates[0] ?? ''}`),
    );
    expect(missing).toEqual([]);
  });
});
