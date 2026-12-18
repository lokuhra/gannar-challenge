/** Exhaustiveness check of a `switch` over a discriminated outcome (conventions/02). */
export function assertNever(value: never): never {
  throw new Error(`unexpected outcome ${JSON.stringify(value)}`);
}
