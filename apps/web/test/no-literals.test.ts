import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/** spec 004 CA-1: every UI string comes from i18n, so no source file may hold one in JSX. */
const WEB_ROOT = join(import.meta.dirname, '..');
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.next', 'test', 'e2e']);
/** Attributes whose value a user reads or a screen reader announces. */
const TEXT_ATTRIBUTES = new Set(['aria-label', 'aria-description', 'title', 'alt', 'placeholder']);
const HAS_LETTER = /\p{L}/u;

function collectTsxFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return SKIPPED_DIRECTORIES.has(entry) ? [] : collectTsxFiles(path);
    }
    return path.endsWith('.tsx') ? [path] : [];
  });
}

/** Returns "file:line text" for each hard-coded UI string found in the source. */
export function findJsxLiterals(fileName: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const report = (node: ts.Node, text: string): void => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    found.push(`${fileName}:${String(line + 1)} ${text.trim()}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && HAS_LETTER.test(node.text)) report(node, node.text);
    if (
      ts.isJsxAttribute(node) &&
      TEXT_ATTRIBUTES.has(node.name.getText(sourceFile)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      HAS_LETTER.test(node.initializer.text)
    ) {
      report(node, node.initializer.text);
    }
    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      ts.isStringLiteral(node.expression) &&
      node.parent.kind !== ts.SyntaxKind.JsxAttribute &&
      HAS_LETTER.test(node.expression.text)
    ) {
      report(node, node.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

describe('no literal UI strings (CA-1)', () => {
  it('detects text, text attributes and string expressions in JSX', () => {
    const offending = [
      'export const A = () => <p>Hello</p>;',
      'export const B = () => <input placeholder="Search" />;',
      'export const C = () => <button aria-label="Close" />;',
      "export const D = () => <p>{'Hello'}</p>;",
    ];
    for (const code of offending) expect(findJsxLiterals('x.tsx', code)).toHaveLength(1);
  });

  it('accepts translated text, symbols and non-text attributes', () => {
    const fine = [
      'export const A = ({ t }: { t: (k: string) => string }) => <p>{t("a")}</p>;',
      'export const B = () => <p>·</p>;',
      'export const C = () => <div className="flex" data-testid="x" />;',
      'export const D = () => <input type="text" autoComplete="username" />;',
    ];
    for (const code of fine) expect(findJsxLiterals('x.tsx', code)).toEqual([]);
  });

  it('finds no literal in apps/web sources', () => {
    const files = collectTsxFiles(WEB_ROOT);
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((file) =>
      findJsxLiterals(relative(WEB_ROOT, file), readFileSync(file, 'utf8')),
    );
    expect(violations).toEqual([]);
  });
});
