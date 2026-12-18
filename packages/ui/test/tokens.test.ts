// Spec 004 CA-10: components use only tokens from packages/ui (no raw colors).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const srcDir = path.join(import.meta.dirname, '..', 'src');
const tokensCss = readFileSync(
  path.join(import.meta.dirname, '..', '..', '..', 'design', 'gannar', 'tokens.css'),
  'utf8',
);
const stylesCss = readFileSync(path.join(srcDir, 'styles.css'), 'utf8');

function componentFiles(): string[] {
  return readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => path.join(srcDir, file));
}

const RAW_COLOR = [
  /#[0-9a-fA-F]{3,8}\b/,
  /\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(/,
  /\b(?:bg|text|border|ring|fill|stroke|outline|divide|from|via|to|shadow)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)\b/,
  /\[(?:#|rgb|hsl|oklch)/,
];

function themeColors(): Set<string> {
  const names = new Set<string>();
  for (const match of `${tokensCss}\n${stylesCss}`.matchAll(/--color-([a-z0-9-]+)\s*:/g)) {
    if (match[1]) names.add(match[1]);
  }
  return names;
}

const NOT_A_COLOR =
  /^(?:xs|sm|base|lg|xl|[2-9]xl|left|center|right|justify|start|end|wrap|nowrap|balance|ellipsis|clip|[trblxyse]|[0-9.]+|solid|dashed|dotted|none|transparent|current|inherit|collapse|separate|spacing-y-\d+|opacity-\d+)$/;

describe('CA-10 components use only tokens', () => {
  it('has component sources to check', () => {
    expect(componentFiles().length).toBeGreaterThanOrEqual(10);
  });

  it('contains no raw color value or default Tailwind palette color', () => {
    for (const file of componentFiles()) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of RAW_COLOR) {
        expect(source, `${path.basename(file)} matches ${String(pattern)}`).not.toMatch(pattern);
      }
    }
  });

  it('every color utility resolves to a theme token', () => {
    const colors = themeColors();
    const unknown: string[] = [];
    for (const file of componentFiles()) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(
        /(?<![\w-])(?:bg|text|border|ring|fill|stroke|outline|divide)-([a-z0-9-]+?)(?:\/\d+)?(?=["'\s`])/g,
      )) {
        const name = match[1] ?? '';
        if (!NOT_A_COLOR.test(name) && !colors.has(name))
          unknown.push(`${path.basename(file)}: ${match[0]}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('every gnr-* class used by a component is defined in tokens.css', () => {
    const defined = new Set([...tokensCss.matchAll(/\.(gnr-[a-z0-9-]+)/g)].map((m) => m[1]));
    const missing: string[] = [];
    for (const file of componentFiles()) {
      for (const match of readFileSync(file, 'utf8').matchAll(/\bgnr-[a-z0-9-]+/g)) {
        if (!defined.has(match[0])) missing.push(`${path.basename(file)}: ${match[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
