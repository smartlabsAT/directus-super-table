/**
 * Issue #63: primitives for recognising fields that own a many-to-one relation
 * and for describing how a related user row is displayed. Pure helpers over
 * store-like inputs; no Directus runtime imports.
 */
/** Tokens used to build a user label, in priority order (name, then email). */
export const USER_LABEL_FIELDS = ['first_name', 'last_name', 'email'] as const;

/** User fields the core `user` display always projects (besides the PK and avatar). */
export const USER_DISPLAY_BASE_FIELDS = ['email', 'first_name', 'last_name'] as const;

/** Prefix of the aliases that carry the raw foreign key of a relational column. */
export const FK_ALIAS_PREFIX = 'slt_fk_';

/** Field displays that render the scalar foreign key itself. */
export const SCALAR_DISPLAYS = ['formatted-value', 'raw'] as const;

/** Placeholder shown for an empty cell. */
export const EMPTY_CELL = '—';

const USERS_COLLECTION = 'directus_users';
const FILES_COLLECTION = 'directus_files';
const AVATAR_FIELD = 'avatar';
const FILE_MODIFIED_FIELD = 'modified_on';

const MANY_TO_ONE_SPECIALS = ['m2o', 'user-created', 'user-updated'] as const;
/** Specials whose relation is not a plain many-to-one (Decision 5). */
const EXCLUDED_SPECIALS = ['file', 'files', 'translations', 'm2a', 'o2m', 'm2m'] as const;

export interface PrimitiveFieldLike {
  field?: string;
  meta?: { special?: string[] | null } | null;
  schema?: { is_primary_key?: boolean | null } | null;
}

export interface PrimitiveFieldsStore {
  getField: (collection: string, field: string) => any;
  getFieldsForCollection?: (collection: string) => PrimitiveFieldLike[] | null | undefined;
}

export interface PrimitiveRelationsStore {
  getRelationsForField: (
    collection: string,
    field: string
  ) =>
    | Array<{ collection?: string; field?: string; related_collection?: string | null }>
    | null
    | undefined;
}

/** Whether the field carries a many-to-one `special` (m2o, user-created, user-updated). */
export function hasManyToOneSpecial(
  field: { meta?: { special?: string[] | null } | null } | null | undefined
): boolean {
  const special = field?.meta?.special;
  if (!special) return false;
  return special.some((s) => (MANY_TO_ONE_SPECIALS as readonly string[]).includes(s));
}

/**
 * Target collection when `collection.field` owns a many-to-one relation, else
 * null. Files, translations, M2A, O2M and M2M fields are excluded.
 */
export function ownedManyToOneTarget(
  collection: string,
  field: string,
  relationsStore: PrimitiveRelationsStore,
  fieldsStore: PrimitiveFieldsStore
): string | null {
  let special: string[];
  let relations: ReturnType<PrimitiveRelationsStore['getRelationsForField']>;
  try {
    special = fieldsStore.getField(collection, field)?.meta?.special ?? [];
    relations = relationsStore.getRelationsForField(collection, field);
  } catch {
    // Stores can throw while they are still hydrating.
    return null;
  }
  if (special.some((s) => (EXCLUDED_SPECIALS as readonly string[]).includes(s))) return null;
  const owned = (relations ?? []).find(
    (r) => r?.collection === collection && r?.field === field && r?.related_collection
  );
  return owned?.related_collection ?? null;
}

const AUDIT_USER_SPECIALS = ['user-created', 'user-updated'] as const;

/**
 * Narrow recognition used by override expansion and the template picker: only
 * audit user fields (`user-created` / `user-updated`) that own an M2O relation.
 * Returns the target collection, else null. Any other field without a relational
 * special keeps its pre-#63 behaviour.
 */
export function ownedAuditUserTarget(
  collection: string,
  field: string,
  relationsStore: PrimitiveRelationsStore,
  fieldsStore: PrimitiveFieldsStore
): string | null {
  let special: string[];
  try {
    special = fieldsStore.getField(collection, field)?.meta?.special ?? [];
  } catch {
    return null;
  }
  if (!special.some((s) => (AUDIT_USER_SPECIALS as readonly string[]).includes(s))) return null;
  return ownedManyToOneTarget(collection, field, relationsStore, fieldsStore);
}

/** Primary key field of a collection from the fields store, or null. */
export function primaryKeyOf(collection: string, fieldsStore: PrimitiveFieldsStore): string | null {
  const fields = fieldsStore.getFieldsForCollection?.(collection) ?? [];
  const pk = fields.find((f) => f?.schema?.is_primary_key === true);
  return pk?.field ?? null;
}

/**
 * Paths (relative to the related user) the core `user` display projects: PK
 * (when known), email, names and, when present in the fields store, `avatar.<files pk>` and
 * `avatar.modified_on`.
 */
export function userDisplayPaths(
  fieldsStore: PrimitiveFieldsStore,
  userPk: string | null
): string[] {
  const paths: string[] = [...(userPk ? [userPk] : []), ...USER_DISPLAY_BASE_FIELDS];
  if (!fieldsStore.getField(USERS_COLLECTION, AVATAR_FIELD)) return paths;
  const filesPk = primaryKeyOf(FILES_COLLECTION, fieldsStore);
  if (filesPk && fieldsStore.getField(FILES_COLLECTION, filesPk)) {
    paths.push(`${AVATAR_FIELD}.${filesPk}`);
  }
  if (fieldsStore.getField(FILES_COLLECTION, FILE_MODIFIED_FIELD)) {
    paths.push(`${AVATAR_FIELD}.${FILE_MODIFIED_FIELD}`);
  }
  return paths;
}
