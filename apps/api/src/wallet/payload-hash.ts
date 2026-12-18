import { createHash } from 'node:crypto';
import { formatOdds, parseOdds, type ReserveRequest } from 'contracts';

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

/** JSON with object keys sorted at every level, so equal payloads hash equally. */
function canonicalJson(value: Json): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item: Json) => canonicalJson(item)).join(',')}]`;
  const record = value as { readonly [key: string]: Json };
  const entries = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] ?? null)}`);
  return `{${entries.join(',')}}`;
}

/**
 * SHA-256 (hex) of the canonical JSON of a validated request: the idempotency fingerprint stored
 * with the operation key. Same key + different hash = IDEMPOTENCY_CONFLICT (spec 003).
 */
export function payloadHash(payload: Json): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

/**
 * The canonical form of a reserve for its fingerprint (D106). The contract allows several
 * spellings of the same odds (`2.5`, `2.50`; `3`, `3.00`), so odds are rewritten with two decimals.
 * Money has a single spelling in the contract (`10.00`), and every other field is compared as sent:
 * selection order, market text and the rest are part of the bet.
 */
export function reserveFingerprint(request: ReserveRequest): string {
  return payloadHash({
    ...request,
    selections: request.selections.map(({ selectionId, ...item }) => ({
      ...item,
      ...(selectionId === undefined ? {} : { selectionId }),
      odds: formatOdds(parseOdds(item.odds)),
    })),
  });
}
