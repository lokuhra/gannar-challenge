import { describe, expect, it } from 'vitest';
import { enumRegistry } from '../src';
import { type Json, componentSchemas, isObject, openapi, walk } from './openapi-document';

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

function enumValues(node: Json | undefined): string[] | undefined {
  if (!isObject(node)) return undefined;
  const values = node['enum'];
  if (!Array.isArray(values)) return undefined;
  return values.map(String);
}

describe('enum parity with contracts/openapi.yaml', () => {
  it('every named enum component equals its zod counterpart exactly', () => {
    const named = Object.entries(componentSchemas).filter(([, node]) => enumValues(node) !== undefined);
    expect(named.length).toBeGreaterThanOrEqual(6);
    for (const [name, node] of named) {
      const registered = enumRegistry[name];
      expect(registered, `enum ${name} is registered`).toBeDefined();
      expect(sorted(registered ?? []), name).toEqual(sorted(enumValues(node) ?? []));
    }
  });

  it('every enum anywhere in the document (inline ones too) is matched by a registered enum', () => {
    const registeredSets = Object.values(enumRegistry).map((values) => sorted(values).join('|'));
    const found: string[] = [];
    walk(openapi, [], (node, path) => {
      const values = enumValues(node);
      // the object holding a property literally called "enum" is not an enum itself
      if (values !== undefined && path[path.length - 1] !== 'properties') {
        found.push(`${path.join('.')} = ${sorted(values).join('|')}`);
        expect(registeredSets, `no registered enum for ${path.join('.')}`).toContain(
          sorted(values).join('|'),
        );
      }
    });
    expect(found.length).toBeGreaterThan(10);
  });

  it('every registered enum is used by the document (no extras)', () => {
    const documentSets = new Set<string>();
    walk(openapi, [], (node) => {
      const values = enumValues(node);
      if (values !== undefined) documentSets.add(sorted(values).join('|'));
    });
    for (const [name, values] of Object.entries(enumRegistry)) {
      expect(documentSets.has(sorted(values).join('|')), `registered enum ${name} not in OpenAPI`).toBe(
        true,
      );
    }
    expect(Object.keys(enumRegistry).length).toBeGreaterThanOrEqual(6);
  });
});
