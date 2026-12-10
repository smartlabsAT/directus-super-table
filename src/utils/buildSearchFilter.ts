import type { Field, Filter } from '@directus/types';
import { createDescribeHop } from './describeHop';
import { stripLanguageSuffix } from './displayHeuristics';
import {
  buildRelationalSearchClause,
  isPolymorphicItemField,
  parseSearchTerm,
  SEARCHABLE_TEXT_TYPES,
  searchConditionForField,
  type SearchTerm,
} from './relationalSearchClause';
import type { DescribeHop } from './resolveRelationalPath';
import { resolveTranslationsCollection } from './resolveTranslationsCollection';

/**
 * Minimal subset of the Directus fields store that this helper depends on.
 * Mirrors the pattern used in `src/utils/displayHeuristics.ts` so consumers
 * can be unit-tested without pulling in the full Pinia store.
 */
interface FieldsStoreLike {
  getField: (collection: string | null, field: string) => Field | null | undefined;
  /** Optional — used to enumerate searchable columns of a translations collection. */
  getFieldsForCollection?: (collection: string) => Field[] | null | undefined;
}

interface RelationsStoreLike {
  getRelationsForField: (
    collection: string,
    field: string
  ) =>
    | Array<{
        collection?: string;
        field?: string;
        related_collection?: string | null;
        meta?: {
          one_collection?: string | null;
          many_collection?: string | null;
          one_field?: string | null;
        } | null;
      }>
    | null
    | undefined;
}

export interface BuildSearchFilterArgs {
  /** The user's raw search input. Empty/whitespace returns null. */
  query: string;
  /** Currently configured (visible) field keys, may include language suffixes (`field:de-DE`) and dot-notation (`translations.name`). */
  visibleFields: string[];
  /** All fields of the collection: searched by the cumulative hidden-field pass and the source of the match-nothing filter. */
  fieldsInCollection: Field[];
  /** Parent collection name. */
  collection: string;
  fieldsStore: FieldsStoreLike;
  /** Optional — required for relational (dotted) columns and the top-level translations alias search. */
  relationsStore?: RelationsStoreLike;
}

/** Separates the segments of a relational column key (`user_created.email`). */
const RELATIONAL_PATH_SEPARATOR = '.';
const ALIAS_FIELD_TYPE = 'alias';
/**
 * Prefix of Directus virtual fields the Studio adds to the fields store
 * (e.g. `directus_files.$thumbnail`). They have no column, so they are never
 * searched (same convention as `splitPathSegments`).
 */
const VIRTUAL_FIELD_PREFIX = '$';

function isVirtualField(fieldKey: string): boolean {
  return fieldKey.startsWith(VIRTUAL_FIELD_PREFIX);
}

/**
 * Build a Directus filter for the user's search input.
 *
 * Replaces Directus' native `?search=` parameter with an explicit `_or` filter
 * because the native parameter cannot reach across translations and other
 * relational targets that this layout commonly exposes.
 *
 * The query is parsed once (`parseSearchTerm`) and every pass produces its
 * leaf condition through the shared `searchConditionForField`: string/text →
 * `_icontains`, uuid → `_eq` for a full UUID, integer → `_eq` for an all-digit
 * query that fits the column; concealed fields and every other type → no
 * clause.
 *
 * Behavior overview:
 *
 *   1. Visible-field pass (per layout configuration)
 *      - dotted column keys (`user_created.email`, `topic.translations.title`,
 *        `treatment.item:service.name`) go unstripped to
 *        `buildRelationalSearchClause`, which nests them
 *        (`{ user_created: { email: { _icontains } } }`) and returns no clause
 *        for a path it cannot prove searchable for this role. A flat dotted
 *        filter key is never sent (Directus answers 403). Each column becomes
 *        its own outer-`_or` entry — sub-fields of the same root are never
 *        merged (a merged object would AND the conditions). Without
 *        `relationsStore` dotted columns produce no clause.
 *      - top-level keys lose their language suffix (`title:de-DE` → `title`)
 *        and are handled once per field:
 *          - a polymorphic M2A item field (e.g. `item:service` on the junction
 *            itself) → no clause (a raw polymorphic key is meaningless)
 *          - translations alias (issue #24 Sub-Bug B fix):
 *              One outer-_or clause per searchable column:
 *              `{ <aliasField>: { _some: { <col1>: { _icontains } } } }`,
 *              `{ <aliasField>: { _some: { <col2>: { _icontains } } } }`, …
 *              (We deliberately do NOT wrap them in a single `_some._or` because
 *              Directus' query parser does not evaluate `_or` inside `_some`
 *              correctly — it returns all rows.)
 *              Detected via `field.meta.special.includes('translations')`, so it
 *              works for any alias name (e.g. `translations`, `i18n`, `localizations`).
 *          - any other field → `{ <fieldKey>: <condition> }`
 *
 *   2. Hidden-field pass — cumulative (issue #24 Sub-Bug A fix)
 *      Runs ALWAYS in addition to the visible pass, not only when the visible
 *      pass yielded nothing. Fields already covered by the visible pass are
 *      skipped via `processedFields` so duplicates do not occur. This makes
 *      the layout's search match the broad coverage of Directus' native
 *      `?search=` parameter, which scans all string/text columns regardless
 *      of which are visible in the layout.
 *      - every field with `meta.hidden !== true` that yields a condition,
 *        except a polymorphic M2A item field
 *
 * Directus virtual fields (`$`-prefixed, e.g. `$thumbnail`) are skipped in
 * both passes and never chosen for the match-nothing filter.
 *
 * Identical clauses (e.g. one relational path in several language columns)
 * are emitted once. Each visible key and each hidden-pass field is evaluated
 * on its own: a store that throws (unloaded during app boot) skips only that
 * field, so this function never throws.
 *
 * @returns `{ _or: [...] }`; a match-nothing filter
 *   (`{ _and: [{ <f>: { _null: true } }, { <f>: { _nnull: true } }] }` on the
 *   primary key, else on the first non-alias, non-virtual field) when the query is
 *   non-empty but no column can be searched — so the table shows no rows
 *   instead of every row; `null` for an empty query or when the collection has
 *   no non-alias, non-virtual field to build that filter on
 */
export function buildSearchFilter(args: BuildSearchFilterArgs): Filter | null {
  const { query, visibleFields, fieldsInCollection, collection, fieldsStore, relationsStore } =
    args;

  const term = query ? parseSearchTerm(query) : null;
  if (!term) return null;

  const conditions: Filter[] = [];
  const emittedClauses = new Set<string>();
  const processedFields = new Set<string>();
  const describeHop: DescribeHop | null = relationsStore
    ? createDescribeHop(
        // describeHop's store contract has no `undefined` result: normalise it to null.
        { getField: (hopCollection, field) => fieldsStore.getField(hopCollection, field) ?? null },
        relationsStore
      )
    : null;

  /** Adds a clause unless an identical one was already emitted. */
  const addClause = (clause: Filter): void => {
    const serialized = JSON.stringify(clause);
    if (emittedClauses.has(serialized)) return;
    emittedClauses.add(serialized);
    conditions.push(clause);
  };

  // Visible-field pass
  for (const fieldKey of visibleFields) {
    try {
      if (fieldKey.includes(RELATIONAL_PATH_SEPARATOR)) {
        if (!relationsStore || !describeHop) continue;
        const clause = buildRelationalSearchClause({
          collection,
          path: fieldKey,
          term,
          fieldsStore,
          relationsStore,
          describeHop,
        });
        if (clause) addClause(clause);
        continue;
      }

      const actualFieldKey = stripLanguageSuffix(fieldKey);
      if (isVirtualField(actualFieldKey)) continue;
      // Avoid duplicate clauses across multi-language configurations
      if (processedFields.has(actualFieldKey)) continue;
      processedFields.add(actualFieldKey);

      buildTopLevelClauses(collection, actualFieldKey, term, fieldsStore, relationsStore).forEach(
        addClause
      );
    } catch {
      // A store can throw during unloaded states (early app boot): skip only this column.
    }
  }

  // Cumulative hidden-field pass — also covers columns the user has not added
  // to the layout. Fields already handled in the visible pass are skipped via
  // `processedFields`, so we never emit duplicate clauses.
  for (const field of fieldsInCollection) {
    try {
      if (processedFields.has(field.field)) continue;
      if (field.meta?.hidden === true || isVirtualField(field.field)) continue;

      const condition = searchConditionForField(field, term);
      if (!condition) continue;
      // Same guard as for visible top-level keys: a raw polymorphic item key is meaningless.
      if (relationsStore && isPolymorphicItemField(collection, field.field, relationsStore)) {
        continue;
      }
      addClause({ [field.field]: condition } as Filter);
      processedFields.add(field.field);
    } catch {
      // A malformed field entry skips only this field.
    }
  }

  return conditions.length > 0 ? ({ _or: conditions } as Filter) : matchNothing(fieldsInCollection);
}

/**
 * The clauses for one top-level (non-dotted) column key, language suffix
 * already stripped.
 */
function buildTopLevelClauses(
  collection: string,
  fieldKey: string,
  term: SearchTerm,
  fieldsStore: FieldsStoreLike,
  relationsStore: RelationsStoreLike | undefined
): Filter[] {
  const field = fieldsStore.getField(collection, fieldKey);
  if (!field) return [];

  // A raw polymorphic M2A item key only means something with a scope.
  if (relationsStore && isPolymorphicItemField(collection, fieldKey, relationsStore)) return [];

  // Top-level translations alias — issue #24 Sub-Bug B fix.
  // Detect via `meta.special` so renamed aliases (e.g. `i18n`, `localizations`)
  // work too, not only the literal field name `translations`.
  if (isTranslationsAlias(field)) {
    return relationsStore
      ? buildTranslationsClauses(collection, fieldKey, term, fieldsStore, relationsStore)
      : [];
  }

  // UUID/integer fields with mismatched input formats are skipped because
  // they only support _eq comparisons in Directus, not _icontains.
  const condition = searchConditionForField(field, term);
  return condition ? [{ [fieldKey]: condition } as Filter] : [];
}

/**
 * A filter no row can match: `<f> IS NULL AND <f> IS NOT NULL` on the primary
 * key, or on the first non-alias, non-virtual field for a role that cannot
 * read the key.
 * (`null` or `{ _or: [] }` would drop the search and show every row.)
 */
function matchNothing(fieldsInCollection: Field[]): Filter | null {
  // Malformed entries (no string `field`) are skipped so this never throws.
  const columns = fieldsInCollection.filter(
    (field) => typeof field?.field === 'string' && !isVirtualField(field.field)
  );
  const target =
    columns.find((field) => field.schema?.is_primary_key === true) ??
    columns.find((field) => field.type !== ALIAS_FIELD_TYPE);
  if (!target) return null;
  return {
    _and: [{ [target.field]: { _null: true } }, { [target.field]: { _nnull: true } }],
  } as Filter;
}

function isTranslationsAlias(field: Field): boolean {
  const special = field.meta?.special;
  return Array.isArray(special) && special.includes('translations');
}

/**
 * A field of the translations collection is searchable when it carries text
 * content the user actually authors. We exclude:
 *   - non-text types (integer/uuid PKs, dates, booleans, etc.)
 *   - hidden fields (per `meta.hidden`)
 *   - M2O relation fields (e.g. `<parent>_id`, `languages_code`)
 *   - schema-level foreign keys, in case `meta.special` is missing
 */
function isSearchableTranslationField(field: Field): boolean {
  if (!SEARCHABLE_TEXT_TYPES.has(field.type)) return false;
  if (field.meta?.hidden === true) return false;

  const special = field.meta?.special;
  if (Array.isArray(special) && special.includes('m2o')) return false;

  // Defensive: even when `special` is missing, the schema can tell us a column is a FK.
  if (field.schema && (field.schema as { foreign_key_table?: string | null }).foreign_key_table) {
    return false;
  }

  return true;
}

/**
 * Build one outer-`_or` clause per searchable text field of the translations
 * collection — each clause is a self-contained `{ <alias>: { _some: { <col>: ... } } }`.
 *
 * IMPORTANT: We deliberately do NOT consolidate into a single
 * `{ <alias>: { _some: { _or: [...] } } }` because Directus' query parser
 * does not evaluate `_or` correctly inside `_some` — it ends up matching
 * every row. The top-level-OR construction is verified to work both
 * for "find any" semantics and as a SQL EXISTS join.
 *
 * Returns an empty array when:
 *   - getFieldsForCollection is not available (incomplete store mock)
 *   - the translations collection cannot be resolved (schema not loaded)
 *   - the translations collection has no searchable text columns
 */
function buildTranslationsClauses(
  parentCollection: string,
  aliasFieldKey: string,
  term: SearchTerm,
  fieldsStore: FieldsStoreLike,
  relationsStore: RelationsStoreLike
): Filter[] {
  if (!fieldsStore.getFieldsForCollection) return [];

  const translationsCollection = resolveTranslationsCollection(
    parentCollection,
    aliasFieldKey,
    relationsStore
  );
  if (!translationsCollection) return [];

  const translationFields = fieldsStore.getFieldsForCollection(translationsCollection) ?? [];
  const clauses: Filter[] = [];
  for (const field of translationFields) {
    if (!isSearchableTranslationField(field)) continue;
    const condition = searchConditionForField(field, term);
    if (!condition) continue;
    clauses.push({ [aliasFieldKey]: { _some: { [field.field]: condition } } } as Filter);
  }
  return clauses;
}
