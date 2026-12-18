/**
 * Eligibility rules deciding which table cells may open the relational edit drawer.
 */

import type { Field } from '@directus/types';
import { isFieldEditable, isRelationalColumn, passesEditGuards } from './fieldSupport';

/** Column keys with a `:lang` suffix or nested path are never top-level. */
const NESTED_KEY_MARKERS: readonly string[] = ['.', ':'];

const SPECIAL_TRANSLATIONS = 'translations';
const SPECIAL_GROUP = 'group';
const AUDIT_SPECIALS: readonly string[] = [
  'user-created',
  'user-updated',
  'date-created',
  'date-updated',
];
const IMAGE_INTERFACES: readonly string[] = ['file-image', 'image'];
const MAIN_VERSION_KEYS: readonly string[] = ['published', 'main'];
const EMPTY_PRIMARY_KEYS: readonly unknown[] = [0, '', '+'];

export interface DrawerRelationLike {
  collection?: string | null;
  field?: string | null;
  meta?: { one_collection_field?: string | null } | null;
}

export interface DrawerFieldCheck {
  collection: string;
  fieldKey: string;
  field: Field | null;
  collectionFields: readonly Field[];
  relations: readonly DrawerRelationLike[];
  canRead(collection: string, field: string): boolean;
  canUpdate(collection: string, field: string): boolean;
}

function getInterface(field: Field): string | undefined {
  return field.meta?.interface ?? (field as { interface?: string }).interface ?? undefined;
}

/**
 * Whether a single column may open the relational drawer (rules 2-8).
 */
export function isDrawerEditableField(check: DrawerFieldCheck): boolean {
  const { collection, fieldKey, field } = check;
  if (!field) return false;

  // Rule 2: top-level column key
  if (NESTED_KEY_MARKERS.some((marker) => fieldKey.includes(marker))) return false;

  // Rule 4: excluded field kinds
  const specials = field.meta?.special ?? [];
  if (specials.includes(SPECIAL_TRANSLATIONS)) return false;
  if (AUDIT_SPECIALS.some((s) => specials.includes(s))) return false;
  // Directus' form omits hidden fields, so the drawer would open empty
  if (field.meta?.hidden === true) return false;
  const fieldInterface = getInterface(field);
  if (fieldInterface && IMAGE_INTERFACES.includes(fieldInterface)) return false;
  const isJunctionItem = check.relations.some(
    (r) => r.collection === collection && r.field === fieldKey && !!r.meta?.one_collection_field
  );
  if (isJunctionItem) return false;

  // Rule 5: non-type guards
  if (!passesEditGuards(field, fieldKey)) return false;

  // Rule 6: permissions
  if (!check.canRead(collection, fieldKey) || !check.canUpdate(collection, fieldKey)) return false;

  // Rule 7: non-group member of the collection's field list
  const inCollectionFields = check.collectionFields.some(
    (f) => f.field === fieldKey && !f.meta?.special?.includes(SPECIAL_GROUP)
  );
  if (!inCollectionFields) return false;

  // Rule 3: relational by relations store
  if (check.relations.length === 0) return false;

  // Rule 8: today's inline editing keeps precedence
  const keepsInlineEditing =
    !isRelationalColumn(field, fieldKey) && isFieldEditable(field, fieldKey);
  return !keepsInlineEditing;
}

/**
 * Rule 9: a primary key that identifies a persisted item.
 */
export function isUsablePrimaryKey(value: unknown): value is string | number {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  return !EMPTY_PRIMARY_KEYS.includes(value);
}

/**
 * True when the table shows the main item, not a content version.
 */
export function isMainItemView(versioned: boolean, versionQuery: unknown): boolean {
  if (!versioned) return true;
  if (versionQuery === undefined || versionQuery === null || versionQuery === '') return true;
  return typeof versionQuery === 'string' && MAIN_VERSION_KEYS.includes(versionQuery);
}

export interface RelationalViewCheck {
  editMode: boolean;
  readonly: boolean;
  primaryKeyField: string | null | undefined;
  versioned: boolean;
  versionQuery: unknown;
}

/**
 * Rule 1 plus a resolvable schema primary key and a main-item view.
 */
export function isRelationalEditingView(check: RelationalViewCheck): boolean {
  return (
    check.editMode &&
    !check.readonly &&
    !!check.primaryKeyField &&
    isMainItemView(check.versioned, check.versionQuery)
  );
}

export interface RelationalEditContext {
  collection: string;
  viewAllowed: boolean;
  isColumnEditable(field: string): boolean;
}

/**
 * The exact check the table hands to the drawer composable.
 */
export function canEditRelationalTarget(
  target: { collection: string; primaryKey: unknown; field: string },
  context: RelationalEditContext
): boolean {
  return (
    target.collection === context.collection &&
    context.viewAllowed &&
    isUsablePrimaryKey(target.primaryKey) &&
    context.isColumnEditable(target.field)
  );
}
