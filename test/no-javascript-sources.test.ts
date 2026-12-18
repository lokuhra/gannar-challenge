import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// conventions/11-stack.md: every source file is TypeScript.
const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.git',
  '.worktrees',
  '.claude',
  '.next',
  'scrapp',
  'design',
]);
const JAVASCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx']);

function findJavascriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name) ? [] : findJavascriptFiles(fullPath);
    }
    return JAVASCRIPT_EXTENSIONS.has(path.extname(entry.name)) ? [fullPath] : [];
  });
}

describe('repository hygiene', () => {
  it('contains no plain JavaScript source files (T01 criterion)', () => {
    expect(findJavascriptFiles(path.resolve(import.meta.dirname, '..'))).toEqual([]);
  });
});
