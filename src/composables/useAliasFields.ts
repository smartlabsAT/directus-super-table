import { computed, unref, type ComputedRef, type Ref } from 'vue';
import { Query } from '@directus/types';
import { get } from '@directus/utils';
// CORE IMPORTS
import { adjustFieldsForDisplays } from '../utils/adjustFieldsForDisplays';
import { createDescribeHop } from '../utils/describeHop';
import {
  planRelationalColumns,
  type CanReadField,
  type PlannerFieldsStore,
  type PlannerRelationsStore,
  type RelationalColumnPlan,
  type RelationalColumnsPlan,
} from '../utils/planRelationalColumns';

interface ColumnDisplayLike {
  template: string;
  display?: string;
}

export type AliasFields =
  | {
      fieldName: string;
      fieldAlias: string;
      fields: string[];
      key: string;
      aliased: true;
    }
  | {
      fieldName: string;
      fields: string[];
      key: string;
      aliased: false;
    };

/**
 * Issue #63: dependencies that enable many-to-one column planning. Without
 * them `useAliasFields` behaves exactly as before (no plans, no FK aliases).
 */
export interface RelationalPlanningDeps {
  fieldsStore: PlannerFieldsStore;
  relationsStore: PlannerRelationsStore;
  canRead: CanReadField;
}

type UsableAliasFields = {
  aliasedFields: ComputedRef<Record<string, AliasFields>>;
  aliasQuery: ComputedRef<Query['alias']>;
  aliasedKeys: ComputedRef<string[]>;
  getFromAliasedItem: <K, T extends Record<string, K>>(item: T, key: string) => K | undefined;
  /** Issue #63: plans of the planned many-to-one columns, keyed by column. */
  relationalPlans: ComputedRef<Record<string, RelationalColumnPlan>>;
  /** Issue #63: FK aliases of the planned columns (alias key → field); also in `aliasQuery`. */
  relationalAlias: ComputedRef<Record<string, string>>;
};

/**
 * Generates aliases for field collisions when fetching the data for each display.
 * @param fields This list of fields to be aliased
 * @param collection The collection the fields belong to
 * @param overrides Optional per-column display overrides (issue #48).
 *                  Forwarded to `adjustFieldsForDisplays` so template tokens
 *                  in overrides expand into deep API field requests.
 * @param relational Optional stores + read check (issue #63). When given,
 *                  top-level many-to-one columns are planned: their projection is
 *                  replaced by the plan's permission-gated fields and an FK alias
 *                  joins `aliasQuery`; every other column keeps its projection.
 * @returns Info about the display fields and if the original fields were aliased
 */
export function useAliasFields(
  fields: Ref<string[]> | string[],
  collection: Ref<string | null> | string | null,
  overrides?: Ref<Record<string, ColumnDisplayLike>> | Record<string, ColumnDisplayLike>,
  relational?: RelationalPlanningDeps
): UsableAliasFields {
  const relationalPlanning = computed<RelationalColumnsPlan | null>(() => {
    const _fields = unref(fields);
    const _collection = unref(collection);
    if (!relational || !_fields || _fields.length === 0 || !_collection) return null;
    const _overrides = unref(overrides) ?? {};

    return planRelationalColumns({
      collection: _collection,
      columns: _fields,
      overrides: _overrides,
      fieldsStore: relational.fieldsStore,
      relationsStore: relational.relationsStore,
      describeHop: createDescribeHop(relational.fieldsStore, relational.relationsStore),
      canRead: relational.canRead,
      baseFields: (column) => adjustFieldsForDisplays([column], _collection, _overrides),
    });
  });

  const relationalPlans = computed(() => relationalPlanning.value?.plans ?? {});
  const relationalAlias = computed(() => relationalPlanning.value?.alias ?? {});

  const aliasedFields = computed(() => {
    const aliasedFields: Record<string, AliasFields> = {};

    const _fields = unref(fields);
    const _collection = unref(collection);
    const _overrides = unref(overrides) ?? {};

    if (!_fields || _fields.length === 0 || !_collection) return aliasedFields;

    // Issue #63: the planner already holds every column's projection (planned
    // columns replaced, the rest from adjustFieldsForDisplays); reuse it.
    const plannedFields = relationalPlanning.value?.fieldsByColumn;
    const projectionOf = (field: string): string[] =>
      plannedFields?.[field] ?? adjustFieldsForDisplays([field], _collection, _overrides);

    // Group fields by their root relation
    const fieldsByRoot = _fields.reduce<Record<string, string[]>>((acc, field) => {
      const fieldName = (field.split('.') as [string])[0];
      if (!acc[fieldName]) acc[fieldName] = [];
      acc[fieldName].push(field);
      return acc;
    }, {});

    // Determine which roots need aliasing (when there are multiple different fields from same relation)
    const needsAliasing = Object.entries(fieldsByRoot).reduce<Record<string, boolean>>(
      (acc, [root, fields]) => {
        // Check if we have multiple different nested fields from the same root
        const uniqueFields = [...new Set(fields)];
        acc[root] = uniqueFields.length > 1 && uniqueFields.some((f) => f.includes('.'));
        return acc;
      },
      {}
    );

    for (const field of _fields) {
      const fieldName = (field.split('.') as [string])[0];

      if (!needsAliasing[fieldName]) {
        aliasedFields[field] = {
          key: field,
          fieldName,
          fields: projectionOf(field),
          aliased: false,
        };
      } else {
        // For relations with multiple fields, we don't alias them individually
        // Instead, we fetch all fields and extract what we need
        aliasedFields[field] = {
          key: field,
          fieldName,
          fields: projectionOf(field),
          aliased: false,
        };
      }
    }

    return aliasedFields;
  });

  const aliasedKeys = computed(() => {
    return Object.values(aliasedFields.value).reduce<string[]>((acc, field) => {
      if (field.aliased) {
        acc.push(field.fieldAlias);
      }

      return acc;
    }, []);
  });

  const aliasQuery = computed(() => {
    if (!aliasedFields.value) return null;
    // Issue #63: seeded with the scalar FK aliases of planned many-to-one columns.
    const fkAliases: Record<string, string> = { ...relationalAlias.value };
    return Object.values(aliasedFields.value).reduce<Record<string, string>>((acc, value) => {
      if (value.aliased) {
        // For nested fields, we need to use just the root field name as the alias value
        // The alias key (fieldAlias) is already a hash without periods
        acc[value.fieldAlias] = value.fieldName;
      }

      return acc;
    }, fkAliases);
  });

  /**
   * Returns the value of the given key from the given item, taking into account aliased fields
   * @param item The item to get the value from
   * @param key The key to get the value for without any alias
   * @returns The value of the given key from the given item
   */
  function getFromAliasedItem<K, T extends Record<string, K>>(item: T, key: string): K | undefined {
    const aliasInfo = Object.values(aliasedFields.value).find((field) => field.key === key);

    // Skip any nested fields prefixed with $ as they dont exist. ($thumbnail as an example)
    // NOTE: deliberately NOT splitPathSegments (resolveRelationalPath.ts) — this
    // normalizes a lookup key for `get(item, key)` (no trim, empty segments kept,
    // string result), it does not tokenize a schema walk.
    key = key.includes('.')
      ? key
          .split('.')
          .filter((k) => !k.startsWith('$'))
          .join('.')
      : key;

    if (!aliasInfo || !aliasInfo.aliased) return get(item, key);

    if (key.includes('.') === false) return get(item, aliasInfo.fieldAlias);

    return get(item, `${aliasInfo.fieldAlias}.${key.split('.').slice(1).join('.')}`);
  }

  return {
    aliasedFields,
    aliasQuery,
    aliasedKeys,
    getFromAliasedItem,
    relationalPlans,
    relationalAlias,
  };
}
