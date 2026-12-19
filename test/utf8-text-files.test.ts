import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';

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
// The suite runs in a container over a Windows bind mount, where one read takes a few milliseconds:
// about 1,100 files read one after another took 4 to 5 s. Reading several at once hides that latency.
const PARALLEL_READS = 16;

function findTextFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name) ? [] : findTextFiles(fullPath);
    }
    return TEXT_EXTENSIONS.has(path.extname(entry.name)) ? [fullPath] : [];
  });
}

async function isValidUtf8(file: string): Promise<boolean> {
  const bytes = await readFile(file);
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

async function findInvalidFiles(root: string): Promise<string[]> {
  const files = findTextFiles(root).values();
  const invalid: string[] = [];
  // The workers share one iterator, so each file is read once.
  const worker = async (): Promise<void> => {
    for (const file of files) {
      if (!(await isValidUtf8(file))) invalid.push(path.relative(root, file));
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_READS }, worker));
  return invalid.sort();
}

describe('repository hygiene', () => {
  it('has only valid UTF-8 text files', async () => {
    expect(await findInvalidFiles(path.resolve(import.meta.dirname, '..'))).toEqual([]);
  });

  it('reports every file that is not valid UTF-8, also in subdirectories', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'utf8-'));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    await mkdir(path.join(root, 'docs'));
    // 0x97 is the Windows-1252 long dash, not valid as UTF-8.
    const windows1252 = Buffer.from([0x61, 0x97, 0x62]);
    await writeFile(path.join(root, 'bad.md'), windows1252);
    await writeFile(path.join(root, 'docs', 'bad.sql'), windows1252);
    await writeFile(path.join(root, 'good.md'), 'canción');

    expect(await findInvalidFiles(root)).toEqual(['bad.md', path.join('docs', 'bad.sql')]);
  });
});
