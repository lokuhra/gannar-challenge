import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Every text file of the repository must be valid UTF-8 (an editor once wrote a Windows-1252 byte in the plan).
const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.git',
  '.worktrees',
  '.claude',
  '.next',
  'scrapp',
]);
const TEXT_EXTENSIONS = new Set(['.md', '.ts', '.tsx', '.json', '.yaml', '.yml', '.sql', '.css']);

function findTextFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name) ? [] : findTextFiles(fullPath);
    }
    return TEXT_EXTENSIONS.has(path.extname(entry.name)) ? [fullPath] : [];
  });
}

function isValidUtf8(file: string): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file));
    return true;
  } catch {
    return false;
  }
}

describe('repository hygiene', () => {
  it('has only valid UTF-8 text files', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const invalid = findTextFiles(root)
      .filter((file) => !isValidUtf8(file))
      .map((file) => path.relative(root, file));
    expect(invalid).toEqual([]);
  });
});
