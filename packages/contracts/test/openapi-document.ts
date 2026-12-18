import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const openapi = parse(
  readFileSync(resolve(__dirname, '../../../contracts/openapi.yaml'), 'utf8'),
) as JsonObject;

function child(node: Json | undefined, key: string): Json | undefined {
  return isObject(node) ? node[key] : undefined;
}

/** `components.schemas` of the document. */
export const componentSchemas: JsonObject = (() => {
  const schemas = child(child(openapi, 'components'), 'schemas');
  if (!isObject(schemas)) throw new Error('openapi: components.schemas missing');
  return schemas;
})();

const REF_PREFIX = '#/components/';

/** Resolves a local `$ref` to the node it points at. */
export function resolveRef(ref: string): Json {
  if (!ref.startsWith(REF_PREFIX)) throw new Error(`unsupported $ref ${ref}`);
  let node: Json | undefined = child(openapi, 'components');
  for (const part of ref.slice(REF_PREFIX.length).split('/')) node = child(node, part);
  if (node === undefined) throw new Error(`dangling $ref ${ref}`);
  return node;
}

/** Name of the component schema a node references, or undefined when it is inline. */
export function schemaRefName(node: Json | undefined): string | undefined {
  const ref = child(node, '$ref');
  const prefix = '#/components/schemas/';
  return typeof ref === 'string' && ref.startsWith(prefix) ? ref.slice(prefix.length) : undefined;
}

/** Every node of the document with its path (dot-separated keys). */
export function walk(node: Json, path: string[], visit: (node: Json, path: string[]) => void): void {
  visit(node, path);
  if (Array.isArray(node)) {
    node.forEach((item, index) => {
      walk(item, [...path, String(index)], visit);
    });
  } else if (isObject(node)) {
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key], visit);
  }
}

export interface BodyEntry {
  key: string;
  /** Component schema name when the body is a `$ref` (directly or through components.responses). */
  schemaName: string | undefined;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function jsonSchemaOf(content: Json | undefined): Json | undefined {
  return child(child(content, 'application/json'), 'schema');
}

function bodiesOfOperation(operation: JsonObject): BodyEntry[] {
  const id = operation['operationId'];
  if (typeof id !== 'string') throw new Error('operation without operationId');
  const entries: BodyEntry[] = [];
  const request = jsonSchemaOf(child(child(operation, 'requestBody'), 'content'));
  if (request !== undefined) {
    entries.push({ key: `${id}.request`, schemaName: schemaRefName(request) });
  }
  const responses = child(operation, 'responses');
  for (const [status, raw] of Object.entries(isObject(responses) ? responses : {})) {
    const ref = child(raw, '$ref');
    const response = typeof ref === 'string' ? resolveRef(ref) : raw;
    const schema = jsonSchemaOf(child(response, 'content'));
    if (schema !== undefined) {
      entries.push({ key: `${id}.${status}`, schemaName: schemaRefName(schema) });
    }
  }
  return entries;
}

/** Every JSON request and response body of every operation, keyed `operationId.request` / `operationId.<status>`. */
export function jsonBodies(): BodyEntry[] {
  const paths = child(openapi, 'paths');
  if (!isObject(paths)) throw new Error('openapi: paths missing');
  return Object.values(paths).flatMap((pathItem) =>
    METHODS.flatMap((method) => {
      const operation = child(pathItem, method);
      return isObject(operation) ? bodiesOfOperation(operation) : [];
    }),
  );
}
