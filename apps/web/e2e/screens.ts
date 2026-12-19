import path from 'node:path';

/**
 * Folder a spec saves its screenshots in. They go to the gitignored results folder, so a normal run leaves
 * the committed screenshots of earlier tasks as they were; `E2E_SAVE_SCREENS=1` writes them as evidence (T121).
 */
export function screensDir(name: string): string {
  return process.env['E2E_SAVE_SCREENS'] === '1'
    ? path.resolve(__dirname, '../../../docs/test-evidence', name)
    : path.resolve(__dirname, '.results/screens', name);
}
