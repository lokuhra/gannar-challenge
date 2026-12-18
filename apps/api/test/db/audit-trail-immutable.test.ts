import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// T52a (D143): the audit trail stays append-only with no exception. No migration may switch off the
// guard of `decisions` or rewrite a stored decision (a relabelled currency would falsify history).
const DIR = path.join(__dirname, '../../db/migrations');
const upPart = (sql: string): string => sql.split('-- Down Migration')[0] ?? sql;
const stripComments = (sql: string): string => sql.replace(/--[^\n]*/g, '');

describe('migrations never touch the decisions audit trail', () => {
  const files = readdirSync(DIR).filter((name) => name.endsWith('.sql'));
  it('finds the migrations', () => {
    expect(files.length).toBeGreaterThan(10);
  });
  it.each(files)('%s', (file) => {
    const sql = stripComments(upPart(readFileSync(path.join(DIR, file), 'utf8')));
    expect(sql).not.toMatch(/DISABLE\s+TRIGGER\s+decisions_/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+decisions\s+DISABLE/i);
    expect(sql).not.toMatch(/UPDATE\s+decisions\b/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+decisions\b/i);
  });
});
