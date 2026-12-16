/**
 * Returns true when a Directus filter node traverses a to-many relation via
 * `_some` — the case where `COUNT(*)` counts the join product instead of
 * distinct items.
 *
 * Walks the full filter tree (arrays, plain objects) and checks every key
 * against the literal string `_some`. Other operator names that start with
 * `_some` (there are none in the current Directus schema, but guard against
 * false positives) do NOT match because the check is an exact equality test.
 */
export function filterUsesSome(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(filterUsesSome);
  if (node && typeof node === 'object') {
    return Object.entries(node).some(([key, value]) => key === '_some' || filterUsesSome(value));
  }
  return false;
}

/** Operators that cross a to-many relation explicitly. */
const TO_MANY_OPERATORS: ReadonlySet<string> = new Set(['_some', '_none']);
/** Operators whose value is a list of nested filters. */
const LOGICAL_OPERATORS: ReadonlySet<string> = new Set(['_and', '_or']);
/** Every Directus filter operator (`_eq`, `_and`, `_some`, …) starts with this prefix. */
const OPERATOR_PREFIX = '_';

function isOperatorKey(key: string): boolean {
  return key.startsWith(OPERATOR_PREFIX);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Returns true when `COUNT(*)` may count the join product of a Directus filter
 * instead of distinct items, so the item count needs `countDistinct(<pk>)`:
 *   - the filter contains `_some` / `_none`, or
 *   - it nests through a relation without an operator (a field key whose
 *     object value holds another field key, e.g.
 *     `{ topic: { translations: { title: { _icontains } } } }`). Directus
 *     applies "some" semantics to an implicitly nested to-many hop, which
 *     joins one row per match.
 *
 * Descends only into `_and` / `_or` lists and into the values of field keys.
 * The value of any other operator (`_eq`, `_in`, `_between`, `_intersects`,
 * …) is data and never inspected, so e.g. a GeoJSON object or a JSON value
 * cannot be mistaken for nesting. A to-one nesting
 * (`{ user_created: { email: … } }`) also returns true; `countDistinct`
 * equals `COUNT(*)` there, so the result only differs where `COUNT(*)` is wrong.
 */
export function filterNeedsDistinctCount(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(filterNeedsDistinctCount);
  if (!isPlainObject(node)) return false;
  return Object.entries(node).some(([key, value]) => {
    if (TO_MANY_OPERATORS.has(key)) return true;
    if (LOGICAL_OPERATORS.has(key)) return filterNeedsDistinctCount(value);
    // Comparison operator: its value is data.
    if (isOperatorKey(key)) return false;
    // Field key: nesting when its value holds another field key.
    if (isPlainObject(value) && !Object.keys(value).every(isOperatorKey)) return true;
    return filterNeedsDistinctCount(value);
  });
}

/** Field shape `readablePrimaryKeyField` reads (a subset of the Directus `Field`). */
export interface PrimaryKeyCandidate {
  field?: unknown;
  schema?: { is_primary_key?: boolean | null } | null;
}

/**
 * The primary key a role can count distinct on: the field of the
 * role-filtered collection fields whose `schema.is_primary_key` is true, or
 * undefined when the role cannot read it. A name guessed elsewhere (e.g. the
 * `id` fallback) is not proof: `countDistinct` on an unreadable key fails with
 * 403, and on a non-key `id` column it undercounts.
 */
export function readablePrimaryKeyField(
  fields: readonly (PrimaryKeyCandidate | null | undefined)[] | null | undefined
): string | undefined {
  for (const candidate of fields ?? []) {
    if (typeof candidate?.field === 'string' && candidate.schema?.is_primary_key === true) {
      return candidate.field;
    }
  }
  return undefined;
}
