import { existsSync } from 'node:fs';
import path from 'node:path';

const CANDIDATES = [
  path.resolve(process.cwd(), '../../contracts/openapi.yaml'),
  path.resolve(process.cwd(), '../contracts/openapi.yaml'),
  path.resolve(process.cwd(), 'contracts/openapi.yaml'),
  path.resolve(__dirname, '../../../../contracts/openapi.yaml'),
  path.resolve(__dirname, '../../../contracts/openapi.yaml'),
  '/app/contracts/openapi.yaml',
];

/** Locates the frozen contract from the source tree, the compiled tree or the production image. */
export function contractPath(): string {
  const found = CANDIDATES.find((candidate) => existsSync(candidate));
  if (found === undefined) {
    throw new Error('contracts/openapi.yaml is missing from this build');
  }
  return found;
}
