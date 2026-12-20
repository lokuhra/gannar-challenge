import { RuleSetSchema, type RuleSet } from 'contracts';

/** Form state: every leaf of the rule set as the text (or flag) the operator sees, keyed by its path. */
export type RuleValues = Record<string, string | boolean>;

const LIMIT_KEYS = [
  'minStake',
  'maxStake',
  'maxPayout',
  'playerExposure',
  'eventLiability',
  'velocityPer10s',
  'maxSelections',
  'minOdds',
  'maxOdds',
  'dailyNetLoss',
] as const satisfies readonly (keyof RuleSet['limits'])[];
export { LIMIT_KEYS };

function walk(value: unknown, path: string, out: RuleValues): void {
  if (typeof value === 'string' || typeof value === 'boolean') {
    out[path] = value;
  } else if (typeof value === 'number') {
    out[path] = String(value);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(item, `${path}.${String(index)}`, out);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value))
      walk(child, path ? `${path}.${key}` : key, out);
  }
}

/** Flattens the rule set into form values; the optional "live" limits start as empty fields. */
export function toValues(rules: RuleSet): RuleValues {
  const values: RuleValues = {};
  walk(rules, '', values);
  for (const key of LIMIT_KEYS) values[`limits.${key}.live`] ??= '';
  return values;
}

function setDeep(target: Record<string, unknown>, path: string[], value: unknown): void {
  let node: Record<string, unknown> = target;
  path.forEach((part, index) => {
    const isLast = index === path.length - 1;
    if (isLast) {
      node[part] = value;
      return;
    }
    const next = path[index + 1] ?? '';
    node[part] ??= /^\d+$/.test(next) ? [] : {};
    node = node[part] as Record<string, unknown>;
  });
}

/**
 * Rebuilds the object the API expects from the form values. Numbers come back as numbers (the type
 * of the leaf in the original rule set decides), an empty "live" limit is left out.
 */
export function fromValues(values: RuleValues, original: RuleSet): unknown {
  const originalNumbers = new Set<string>();
  const collect = (value: unknown, path: string): void => {
    if (typeof value === 'number') originalNumbers.add(path);
    else if (Array.isArray(value))
      value.forEach((v, i) => {
        collect(v, `${path}.${String(i)}`);
      });
    else if (typeof value === 'object' && value !== null) {
      for (const [k, v] of Object.entries(value)) collect(v, path ? `${path}.${k}` : k);
    }
  };
  collect(original, '');
  const result: Record<string, unknown> = {};
  for (const [path, raw] of Object.entries(values)) {
    if (path.endsWith('.live') && raw === '') continue;
    let value: unknown = raw;
    if (originalNumbers.has(path))
      value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : undefined;
    setDeep(result, path.split('.'), value);
  }
  return result;
}

/** `rules.limits[0].x`, `$.limits.x` and `limits.x` all name the same field. */
export function normalizePath(path: string): string {
  return path
    .replace(/^(\$\.?|rules\.?)/, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/^\./, '');
}

export type FieldErrors = Record<string, string>;

/** Validates with the contract schema; the issue paths are the form's field paths. */
export function validate(
  values: RuleValues,
  original: RuleSet,
): { rules: RuleSet } | { errors: string[] } {
  const parsed = RuleSetSchema.safeParse(fromValues(values, original));
  if (parsed.success) return { rules: parsed.data };
  return { errors: parsed.error.issues.map((issue) => issue.path.join('.')) };
}
