import { toJSONSchema } from 'zod';
import { describe, expect, it } from 'vitest';
import { bodyRegistry, schemaRegistry } from '../src';
import {
  type Json,
  type JsonObject,
  componentSchemas,
  isObject,
  jsonBodies,
  openapi,
  resolveRef,
  schemaRefName,
  walk,
} from './openapi-document';

describe('schema coverage', () => {
  it('every components.schemas entry has a zod counterpart, and no extras exist', () => {
    expect(Object.keys(schemaRegistry).sort()).toEqual(Object.keys(componentSchemas).sort());
  });

  it('every JSON request/response body of every operation has a zod schema', () => {
    const expected = jsonBodies().map((entry) => entry.key);
    expect(expected.length).toBeGreaterThan(25);
    expect(Object.keys(bodyRegistry).sort()).toEqual(expected.sort());
  });

  it('bodies that reference a component use that component schema', () => {
    for (const entry of jsonBodies()) {
      if (entry.schemaName !== undefined) {
        expect(bodyRegistry[entry.key], entry.key).toBe(schemaRegistry[entry.schemaName]);
      }
    }
  });
});

function propertiesOf(node: Json | undefined): { keys: string[]; required: string[] } {
  const keys: string[] = [];
  const required: string[] = [];
  if (!isObject(node)) return { keys, required };
  const own = node['properties'];
  if (isObject(own)) keys.push(...Object.keys(own));
  const req = node['required'];
  if (Array.isArray(req)) required.push(...req.map(String));
  const parts = node['allOf'];
  if (Array.isArray(parts)) {
    for (const part of parts) {
      const ref = isObject(part) ? part['$ref'] : undefined;
      const resolved = typeof ref === 'string' ? resolveRef(ref) : part;
      const sub = propertiesOf(resolved);
      keys.push(...sub.keys);
      required.push(...sub.required);
    }
  }
  return { keys, required };
}

describe('schema shape parity', () => {
  it('object schemas have the same property names and required set as the OpenAPI schema', () => {
    let compared = 0;
    for (const [name, node] of Object.entries(componentSchemas)) {
      const expected = propertiesOf(node);
      if (expected.keys.length === 0) continue;
      const schema = schemaRegistry[name];
      expect(schema, name).toBeDefined();
      if (schema === undefined) continue;
      const json = toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonObject;
      const actual = propertiesOf(json);
      expect(actual.keys.sort(), `${name} properties`).toEqual([...new Set(expected.keys)].sort());
      expect(actual.required.sort(), `${name} required`).toEqual([...new Set(expected.required)].sort());
      compared += 1;
    }
    expect(compared).toBeGreaterThan(25);
  });

  it('string patterns of the primitives are identical to the OpenAPI ones', () => {
    for (const name of ['Money', 'Odds', 'Currency', 'PlayerId', 'ReserveId', 'EventId']) {
      const schema = schemaRegistry[name];
      expect(schema, name).toBeDefined();
      if (schema === undefined) continue;
      const json = toJSONSchema(schema, { io: 'input' }) as JsonObject;
      const expected = componentSchemas[name];
      expect(json['pattern'], name).toBe(isObject(expected) ? expected['pattern'] : undefined);
    }
  });
});

describe('OpenAPI examples validate against the zod schemas', () => {
  it('every example/examples entry is mapped to a schema and passes it', () => {
    let validated = 0;
    walk(openapi, [], (node, path) => {
      const last = path[path.length - 1];
      if (last !== 'example' && last !== 'examples') return;
      const parentPath = path.slice(0, -1);
      let parent: Json = openapi;
      for (const part of parentPath) {
        if (!isObject(parent)) break;
        parent = parent[part] ?? null;
      }
      // components.schemas.<Name>.examples, or a media type next to a $ref schema
      let name: string | undefined;
      if (parentPath.length === 3 && parentPath[0] === 'components' && parentPath[1] === 'schemas') {
        name = parentPath[2];
      } else if (isObject(parent)) {
        name = schemaRefName(parent['schema']);
      }
      expect(name, `example at ${path.join('.')} has no mapped schema`).toBeDefined();
      const schema = name === undefined ? undefined : schemaRegistry[name];
      expect(schema, `no zod schema for ${name ?? '?'}`).toBeDefined();
      const items: Json[] = last === 'examples' && Array.isArray(node) ? node : [node];
      for (const item of items) {
        const result = schema?.safeParse(item);
        expect(result?.success, `${path.join('.')}: ${JSON.stringify(result?.error?.issues)}`).toBe(true);
        validated += 1;
      }
    });
    expect(validated).toBeGreaterThanOrEqual(7);
  });
});

describe('behaviour of the money and request schemas', () => {
  it('rejects malformed money, odds and unknown keys', () => {
    const money = schemaRegistry['Money'];
    const odds = schemaRegistry['Odds'];
    const reserve = schemaRegistry['ReserveRequest'];
    expect(money?.safeParse('20.00').success).toBe(true);
    expect(money?.safeParse('20.0').success).toBe(false);
    expect(money?.safeParse('-1.00').success).toBe(false);
    expect(money?.safeParse(20).success).toBe(false);
    expect(odds?.safeParse('2.3').success).toBe(true);
    expect(odds?.safeParse('0.99').success).toBe(false);
    const valid = {
      reserveId: 'R-1',
      playerId: 'P-1',
      currency: 'USD',
      stake: '1.00',
      potentialPayout: '2.00',
      selections: [{ eventId: 'E-1', market: 'm', odds: '2.00', isLive: false }],
    };
    expect(reserve?.safeParse(valid).success).toBe(true);
    expect(reserve?.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    expect(reserve?.safeParse({ ...valid, selections: [] }).success).toBe(false);
  });
});
