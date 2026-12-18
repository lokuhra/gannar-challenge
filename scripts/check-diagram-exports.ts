// Checks that a draw.io diagram and its exports exist and are usable.
// Usage: node scripts/check-diagram-exports.ts <basename>   (e.g. docs/diagrams/02-aws-production)
// Fails unless <basename>.drawio, .png and .svg exist, are non-empty and the SVG has no error marker.
import { existsSync, readFileSync, statSync } from 'node:fs';

const base = process.argv[2];
if (!base) {
  console.error('Usage: node scripts/check-diagram-exports.ts <basename>');
  process.exit(2);
}

const errors: string[] = [];
for (const ext of ['drawio', 'png', 'svg']) {
  const file = `${base}.${ext}`;
  if (!existsSync(file)) errors.push(`missing: ${file}`);
  else if (statSync(file).size === 0) errors.push(`empty: ${file}`);
}
if (errors.length === 0) {
  const svg = readFileSync(`${base}.svg`, 'utf8');
  if (!/<svg[\s>]/.test(svg)) errors.push(`not an SVG: ${base}.svg`);
  if (/Syntax error in text|Parse error on line|class="error-(icon|text)"/i.test(svg)) {
    errors.push(`error marker found in ${base}.svg`);
  }
}
if (errors.length > 0) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log(`ok: ${base}.drawio, .png and .svg are present and valid`);
