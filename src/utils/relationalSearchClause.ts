import type { Filter } from '@directus/types';
import { resolveM2ARelation } from './resolveM2ARelation';
import { splitPathSegments, type DescribeHop, type HopKind } from './resolveRelationalPath';

/**
 * Search clauses for the toolbar search.
 *
 * - `parseSearchTerm` parses the raw query once (text / UUID / integer).
 * - `searchConditionForField` is the single leaf rule shared by every search
 *   pass (direct fields, hidden fields, translations alias, relational walk),
 *   so the passes cannot drift apart.
 * - `buildRelationalSearchClause` turns a dotted column key such as
 *   `user_created.email` into a nested filter
 *   (`{ user_created: { email: { _icontains } } }`). Directus rejects a flat
 *   dotted filter key with 403, so a dotted key must never be sent as-is.
 *
 * The walker only emits a clause it can prove from the role-filtered schema:
 * any segment it cannot confirm yields `null` (no clause), never an error.
 */

/** A parsed toolbar search query. */
export interface SearchTerm {
  /** The trimmed query. */
  text: string;
  /** The trimmed query when it is a full UUID, otherwise null. */
  uuid: string | null;
  /** The parsed value when the trimmed query is all digits, otherwise null. */
  integer: number | null;
}

/** Field shape the leaf rule reads (a subset of the Directus `Field`). */
export interface SearchConditionField {
  type: string;
  schema?: { data_type?: string | null } | null;
  meta?: { special?: string[] | null } | null;
}

/** Field shape the walker reads from the fields store. */
export interface SearchField extends SearchConditionField {
  meta?: {
    special?: string[] | null;
    options?: { allowedCollections?: string[] | null } | null;
  } | null;
}

/** Minimal subset of the Directus fields store used by the walker. */
export interface SearchFieldsStore {
  getField: (collection: string, field: string) => SearchField | null | undefined;
}

/** Relation shape the walker reads (a subset of the Directus `Relation`). */
export interface SearchRelation {
  collection?: string;
  field?: string;
  related_collection?: string | null;
  meta?: {
    one_field?: string | null;
    junction_field?: string | null;
    one_collection_field?: string | null;
    one_allowed_collections?: string[] | null;
  } | null;
}

/** Minimal subset of the Directus relations store used by the walker. */
export interface SearchRelationsStore {
  getRelationsForField: (collection: string, field: string) => SearchRelation[] | null | undefined;
}

export interface RelationalSearchArgs {
  /** Collection the column key starts on. */
  collection: string;
  /** Raw dotted column key, language suffix included (e.g. `translations.title:de-DE`). */
  path: string;
  term: SearchTerm;
  fieldsStore: SearchFieldsStore;
  relationsStore: SearchRelationsStore;
  describeHop: DescribeHop;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGITS_REGEX = /^\d+$/;
const DECIMAL_RADIX = 10;

/** Field types searched with `_icontains` (the single definition for every search pass). */
export const SEARCHABLE_TEXT_TYPES: ReadonlySet<string> = new Set(['string', 'text']);
const UUID_FIELD_TYPE = 'uuid';
const INTEGER_FIELD_TYPE = 'integer';
/** `meta.special` flag of fields whose value Directus never exposes (e.g. tokens, passwords). */
const CONCEAL_SPECIAL = 'conceal';

const SMALLINT_MAX = 32767;
const INT4_MAX = 2147483647;
/**
 * Upper bound of an integer column by its physical `schema.data_type`
 * (lower-cased). Directus reports PostgreSQL `smallint` and MySQL
 * `INT UNSIGNED` both as type `integer`; PostgreSQL rejects an out-of-range
 * bound value and fails the whole search, so the exact-match clause is only
 * sent when the value fits. Any other or missing `data_type` (MySQL `int`,
 * `mediumint`, …) gets no limit beyond `Number.MAX_SAFE_INTEGER`, because
 * those databases compare out-of-range values without an error.
 */
const INTEGER_COLUMN_MAX: ReadonlyMap<string, number> = new Map([
  ['smallint', SMALLINT_MAX],
  ['int2', SMALLINT_MAX],
  ['integer', INT4_MAX],
  ['int4', INT4_MAX],
]);

/** Separates an M2A scope (`item:service`) or a language suffix (`title:de-DE`) from a key. */
const KEY_SUFFIX_SEPARATOR = ':';
/** A relational column key has at least a root field and a sub-field. */
const MIN_RELATIONAL_SEGMENTS = 2;
const SOME_OPERATOR = '_some';

/** To-one hops: the walk descends into the related collection. */
const TO_ONE_HOPS: ReadonlySet<HopKind> = new Set<HopKind>(['m2o', 'file']);
/** To-many hops the walk can cross (`files` is not walkable: its junction is not exposed). */
const TO_MANY_HOPS: ReadonlySet<HopKind> = new Set<HopKind>(['o2m', 'm2m', 'translations']);
const M2A_HOP: HopKind = 'm2a';

/**
 * Parse the raw search input once for every search pass.
 *
 * @returns null for empty / whitespace-only input
 */
export function parseSearchTerm(query: string): SearchTerm | null {
  const text = query.trim();
  if (text === '') return null;
  return {
    text,
    uuid: UUID_REGEX.test(text) ? text : null,
    integer: DIGITS_REGEX.test(text) ? Number.parseInt(text, DECIMAL_RADIX) : null,
  };
}

/**
 * The filter condition for one field, or null when the field cannot be
 * searched with this term:
 *   - concealed fields → null (Directus rejects filters on them)
 *   - `string` / `text` → `{ _icontains: <text> }`
 *   - `uuid` → `{ _eq: <uuid> }` only for a full UUID
 *   - `integer` → `{ _eq: <int> }` only for an all-digit query that fits the column
 *   - every other type → null
 */
export function searchConditionForField(
  field: SearchConditionField,
  term: SearchTerm
): Record<string, unknown> | null {
  if (field.meta?.special?.includes(CONCEAL_SPECIAL)) return null;

  if (SEARCHABLE_TEXT_TYPES.has(field.type)) return { _icontains: term.text };
  if (field.type === UUID_FIELD_TYPE) return term.uuid !== null ? { _eq: term.uuid } : null;
  if (field.type === INTEGER_FIELD_TYPE) {
    return term.integer !== null && integerFitsColumn(field, term.integer)
      ? { _eq: term.integer }
      : null;
  }
  return null;
}

function integerFitsColumn(field: SearchConditionField, value: number): boolean {
  if (!Number.isSafeInteger(value)) return false;
  const dataType = field.schema?.data_type?.toLowerCase();
  const max = dataType ? INTEGER_COLUMN_MAX.get(dataType) : undefined;
  return max === undefined || value <= max;
}

/**
 * Build the nested search clause for a dotted column key, or null when the
 * path cannot be proven searchable for this role and term.
 *
 * - Every segment must exist in the (role-filtered) fields store.
 * - `m2o` / `file` hops nest without an operator.
 * - `o2m` / `m2m` / `translations` / `m2a` hops get `_some` only when they are
 *   the FIRST segment; deeper to-many hops nest without an operator, because
 *   Directus applies "some" semantics to an implicitly nested to-many hop and
 *   answers 400 for `_some` below the first level.
 * - An `m2a` alias hop moves to its junction collection.
 * - A segment `<itemField>:<collection>` (e.g. `item:service`) at any position
 *   (also first, for a view on the junction itself) is an M2A scope when the
 *   current collection's `<itemField>` is readable and carries the polymorphic
 *   relation, and `<collection>` is inside that relation's
 *   `one_allowed_collections` (when non-empty). The scope key is emitted
 *   verbatim without an operator (it is to-one) and the walk continues on the
 *   target collection.
 * - Any other `:` is a language suffix in the last segment (the leaf is the
 *   text before it) and yields null elsewhere.
 * - A leaf that is a polymorphic item field yields null: bare (`treatment.item`)
 *   or ending on a scope (`treatment.item:service`) there is nothing
 *   meaningful to search and Directus may demand a scope. Besides the relation
 *   test (`isPolymorphicItemField`), the item field named by the preceding
 *   m2a hop counts too, so this also holds when the polymorphic relation is
 *   hidden from the role.
 * - `scalar`, `files` or unresolvable mid-path hops, a non-searchable leaf and
 *   any store error yield null.
 */
export function buildRelationalSearchClause(args: RelationalSearchArgs): Filter | null {
  try {
    return walkRelationalPath(args);
  } catch {
    // Stores can throw during unloaded states (early app boot): no clause.
    return null;
  }
}

interface ClauseWrapper {
  key: string;
  some: boolean;
}

function walkRelationalPath(args: RelationalSearchArgs): Filter | null {
  const { collection, path, term, fieldsStore, relationsStore, describeHop } = args;

  const segments = splitPathSegments(path);
  if (segments.length < MIN_RELATIONAL_SEGMENTS) return null;
  const lastIndex = segments.length - 1;

  const wrappers: ClauseWrapper[] = [];
  /** Junction collection → item field, for every m2a hop crossed. */
  const m2aItemFields = new Map<string, string>();
  let current = collection;

  for (let index = 0; index < lastIndex; index += 1) {
    const segment = segments[index]!;

    if (segment.includes(KEY_SUFFIX_SEPARATOR)) {
      const target = resolveScopeTarget(current, segment, fieldsStore, relationsStore);
      if (!target) return null;
      wrappers.push({ key: segment, some: false });
      current = target;
      continue;
    }

    if (!fieldsStore.getField(current, segment)) return null;

    const isFirst = index === 0;
    const hop = describeHop(current, segment);
    let next: string | null | undefined;

    if (TO_ONE_HOPS.has(hop.kind)) {
      wrappers.push({ key: segment, some: false });
      next = hop.relatedCollection;
    } else if (TO_MANY_HOPS.has(hop.kind)) {
      wrappers.push({ key: segment, some: isFirst });
      next = hop.relatedCollection;
    } else if (hop.kind === M2A_HOP) {
      wrappers.push({ key: segment, some: isFirst });
      // The fallback path (polymorphic relation hidden) still names the item field.
      const m2a = resolveM2ARelation(current, segment, relationsStore, fieldsStore);
      next = m2a?.junctionCollection;
      if (m2a && next) m2aItemFields.set(next, m2a.itemField);
    } else {
      // scalar, files or unknown: not walkable.
      return null;
    }

    if (!next) return null;
    current = next;
  }

  // The last segment may carry a language suffix (`title:de-DE` → `title`).
  const leafName = segments[lastIndex]!.split(KEY_SUFFIX_SEPARATOR)[0]!;
  const leaf = fieldsStore.getField(current, leafName);
  if (!leaf) return null;
  // Covers both a bare item leaf and a path ending on a scope (`item:service`).
  if (
    m2aItemFields.get(current) === leafName ||
    isPolymorphicItemField(current, leafName, relationsStore)
  ) {
    return null;
  }
  const condition = searchConditionForField(leaf, term);
  if (!condition) return null;

  return wrappers.reduceRight<Record<string, unknown>>(
    (inner, { key, some }) => ({ [key]: some ? { [SOME_OPERATOR]: inner } : inner }),
    { [leafName]: condition }
  ) as Filter;
}

/**
 * The target collection of an M2A scope segment `<itemField>:<collection>`
 * on `collection`, or null when the segment is not a confirmed scope: the
 * item field must be readable and carry the polymorphic relation, and the
 * target must be allowed by it (when the allow-list is non-empty).
 */
function resolveScopeTarget(
  collection: string,
  segment: string,
  fieldsStore: SearchFieldsStore,
  relationsStore: SearchRelationsStore
): string | null {
  const separatorIndex = segment.indexOf(KEY_SUFFIX_SEPARATOR);
  const itemField = segment.slice(0, separatorIndex);
  const target = segment.slice(separatorIndex + KEY_SUFFIX_SEPARATOR.length);
  if (itemField === '' || target === '') return null;
  if (!fieldsStore.getField(collection, itemField)) return null;

  const polymorphic = findPolymorphicRelation(collection, itemField, relationsStore);
  if (!polymorphic) return null;

  const allowed = polymorphic.meta?.one_allowed_collections ?? [];
  if (allowed.length > 0 && !allowed.includes(target)) return null;
  return target;
}

/**
 * Whether `collection.field` is a polymorphic M2A item field (the junction
 * column whose value only means something together with a scope, e.g.
 * `item`), judged by the relation the field owns. Never throws: a store
 * error counts as "not proven" (false).
 */
export function isPolymorphicItemField(
  collection: string,
  field: string,
  relationsStore: SearchRelationsStore
): boolean {
  try {
    return findPolymorphicRelation(collection, field, relationsStore) !== undefined;
  } catch {
    return false;
  }
}

/**
 * The polymorphic M2A relation owned by `collection.field` (the junction's
 * item field, identified by `meta.one_collection_field`), if any. The single
 * home of the relation test used by scopes and item leaves.
 */
function findPolymorphicRelation(
  collection: string,
  field: string,
  relationsStore: SearchRelationsStore
): SearchRelation | undefined {
  return (relationsStore.getRelationsForField(collection, field) ?? []).find(
    (r) => r?.collection === collection && r?.field === field && !!r?.meta?.one_collection_field
  );
}
