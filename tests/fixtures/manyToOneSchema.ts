/**
 * Issue #63: store-like schema fixtures for many-to-one column planning tests.
 * The fields store and relations store mimic the shapes the Directus app stores
 * expose (role-filtered in production); `makeCanRead` mimics
 * `usePermissions().canRead` over a per-collection field allow-list.
 */

export interface FixtureField {
  field: string;
  type?: string;
  meta?: {
    special?: string[] | null;
    display?: string | null;
    display_options?: Record<string, unknown> | null;
    interface?: string | null;
  } | null;
  schema?: { is_primary_key?: boolean; foreign_key_table?: string | null } | null;
}

export interface FixtureRelation {
  collection: string;
  field: string;
  related_collection: string | null;
  meta?: {
    one_field?: string | null;
    junction_field?: string | null;
    one_collection_field?: string | null;
    one_allowed_collections?: string[] | null;
  } | null;
}

const pk = (field = 'id'): FixtureField => ({ field, schema: { is_primary_key: true } });
const plain = (field: string): FixtureField => ({ field });

export const NOTES_FIELDS: Record<string, FixtureField[]> = {
  notes: [
    pk(),
    plain('title'),
    { field: 'user_updated', type: 'uuid', meta: { special: ['user-updated'], display: null } },
    {
      field: 'owner',
      type: 'uuid',
      meta: {
        special: ['m2o'],
        display: 'user',
        display_options: { display: 'avatar', circle: true },
      },
    },
    { field: 'reviewer', type: 'uuid', meta: { special: ['m2o'], display: null } },
    {
      field: 'category',
      type: 'integer',
      meta: { special: ['m2o'], display: 'formatted-value', display_options: { bold: true } },
    },
    { field: 'topic', type: 'integer', meta: { special: ['m2o'], display: null } },
    {
      field: 'topic_rv',
      type: 'integer',
      meta: {
        special: ['m2o'],
        display: 'related-values',
        display_options: { template: '{{name}}' },
      },
    },
    {
      field: 'legacy_owner',
      type: 'integer',
      meta: { special: null, interface: 'input', display: null },
    },
    { field: 'project', type: 'integer', meta: { special: ['m2o'], display: null } },
    { field: 'batch', type: 'integer', meta: { special: ['m2o'], display: null } },
    { field: 'cover', type: 'uuid', meta: { special: ['file'], display: 'image' } },
    { field: 'tags', type: 'alias', meta: { special: ['m2m'] } },
    { field: 'blocks', type: 'alias', meta: { special: ['m2a'] } },
    { field: 'translations', type: 'alias', meta: { special: ['translations'] } },
  ],
  directus_users: [
    pk(),
    plain('first_name'),
    plain('last_name'),
    plain('email'),
    { field: 'avatar', type: 'uuid', meta: { special: ['file'] } },
  ],
  directus_files: [
    pk(),
    plain('title'),
    plain('type'),
    plain('filename_download'),
    plain('modified_on'),
  ],
  categories: [pk(), plain('slug'), plain('name')],
  topics: [
    pk(),
    plain('name'),
    plain('private_note'),
    { field: 'translations', type: 'alias', meta: { special: ['translations'] } },
    { field: 'tags', type: 'alias', meta: { special: ['m2m'] } },
    { field: 'sections', type: 'alias', meta: { special: ['m2a'] } },
    { field: 'gallery', type: 'alias', meta: { special: ['files'] } },
    { field: 'comments', type: 'alias', meta: { special: ['o2m'] } },
  ],
  comments: [pk(), plain('topic'), plain('body')],
  topics_translations: [pk(), plain('topics_id'), plain('languages_code'), plain('title')],
  topics_tags: [
    pk(),
    plain('topics_id'),
    { field: 'tags_id', schema: { foreign_key_table: 'tags' } },
  ],
  topics_sections: [pk(), plain('topics_id'), plain('item'), plain('collection')],
  topics_files: [pk(), plain('topics_id'), plain('directus_files_id')],
  people: [pk(), plain('name')],
  // No name / title / label: the #48 heuristic finds no label field.
  batches: [pk(), plain('code')],
  projects: [
    pk(),
    plain('name'),
    { field: 'owner', type: 'uuid', meta: { special: ['m2o'], display: null } },
    { field: 'user_updated', type: 'uuid', meta: { special: ['user-updated'], display: null } },
  ],
  tags: [pk(), plain('name')],
  notes_tags: [
    pk(),
    plain('notes_id'),
    { field: 'tags_id', schema: { foreign_key_table: 'tags' } },
  ],
  notes_translations: [pk(), plain('notes_id'), plain('languages_code'), plain('title')],
  notes_blocks: [pk(), plain('notes_id'), plain('item'), plain('collection')],
};

export const NOTES_RELATIONS: FixtureRelation[] = [
  { collection: 'notes', field: 'user_updated', related_collection: 'directus_users' },
  { collection: 'notes', field: 'owner', related_collection: 'directus_users' },
  { collection: 'notes', field: 'reviewer', related_collection: 'directus_users' },
  { collection: 'notes', field: 'category', related_collection: 'categories' },
  { collection: 'notes', field: 'topic', related_collection: 'topics' },
  { collection: 'notes', field: 'topic_rv', related_collection: 'topics' },
  { collection: 'notes', field: 'legacy_owner', related_collection: 'people' },
  { collection: 'notes', field: 'project', related_collection: 'projects' },
  { collection: 'notes', field: 'batch', related_collection: 'batches' },
  { collection: 'notes', field: 'cover', related_collection: 'directus_files' },
  { collection: 'directus_users', field: 'avatar', related_collection: 'directus_files' },
  { collection: 'projects', field: 'owner', related_collection: 'directus_users' },
  { collection: 'projects', field: 'user_updated', related_collection: 'directus_users' },
  {
    collection: 'notes_tags',
    field: 'notes_id',
    related_collection: 'notes',
    meta: { one_field: 'tags', junction_field: 'tags_id' },
  },
  {
    collection: 'notes_tags',
    field: 'tags_id',
    related_collection: 'tags',
    meta: { one_field: null, junction_field: 'notes_id' },
  },
  {
    collection: 'notes_translations',
    field: 'notes_id',
    related_collection: 'notes',
    meta: { one_field: 'translations', junction_field: 'languages_code' },
  },
  {
    collection: 'notes_blocks',
    field: 'notes_id',
    related_collection: 'notes',
    meta: { one_field: 'blocks', junction_field: 'item' },
  },
  {
    collection: 'notes_blocks',
    field: 'item',
    related_collection: null,
    meta: { one_collection_field: 'collection', one_allowed_collections: ['topics'] },
  },
  {
    collection: 'comments',
    field: 'topic',
    related_collection: 'topics',
    meta: { one_field: 'comments', junction_field: null },
  },
  {
    collection: 'topics_translations',
    field: 'topics_id',
    related_collection: 'topics',
    meta: { one_field: 'translations', junction_field: 'languages_code' },
  },
  {
    collection: 'topics_tags',
    field: 'topics_id',
    related_collection: 'topics',
    meta: { one_field: 'tags', junction_field: 'tags_id' },
  },
  {
    collection: 'topics_tags',
    field: 'tags_id',
    related_collection: 'tags',
    meta: { one_field: null, junction_field: 'topics_id' },
  },
  {
    collection: 'topics_sections',
    field: 'topics_id',
    related_collection: 'topics',
    meta: { one_field: 'sections', junction_field: 'item' },
  },
  {
    collection: 'topics_sections',
    field: 'item',
    related_collection: null,
    meta: { one_collection_field: 'collection', one_allowed_collections: ['categories'] },
  },
  {
    collection: 'topics_files',
    field: 'topics_id',
    related_collection: 'topics',
    meta: { one_field: 'gallery', junction_field: 'directus_files_id' },
  },
  {
    collection: 'topics_files',
    field: 'directus_files_id',
    related_collection: 'directus_files',
    meta: { one_field: null, junction_field: 'topics_id' },
  },
];

export interface SchemaVariant {
  /** Relations (by `collection.field`) the role-filtered store does not contain. */
  withoutRelations?: string[];
  /** Collections whose primary key flag is missing from the fields store. */
  withoutPrimaryKey?: string[];
  /** Fields (by `collection.field`) deleted from the schema. */
  withoutFields?: string[];
  /** Additional plain fields (by `collection.field`). */
  extraFields?: string[];
}

export function makeSchemaStores(variant: SchemaVariant = {}) {
  const hiddenRelations = new Set(variant.withoutRelations ?? []);
  const noPk = new Set(variant.withoutPrimaryKey ?? []);
  const deleted = new Set(variant.withoutFields ?? []);
  const fields: Record<string, FixtureField[]> = Object.fromEntries(
    Object.entries(NOTES_FIELDS).map(([collection, list]) => [
      collection,
      list
        .filter((f) => !deleted.has(`${collection}.${f.field}`))
        .map((f) => (noPk.has(collection) ? { ...f, schema: null } : f)),
    ])
  );
  for (const key of variant.extraFields ?? []) {
    const [collection, field] = key.split('.') as [string, string];
    (fields[collection] ??= []).push(plain(field));
  }
  const relations = NOTES_RELATIONS.filter(
    (r) => !hiddenRelations.has(`${r.collection}.${r.field}`)
  );

  const fieldsStore = {
    getField: (collection: string, field: string) =>
      fields[collection]?.find((f) => f.field === field) ?? null,
    getFieldsForCollection: (collection: string) => fields[collection] ?? [],
  };
  const relationsStore = {
    // Mirrors the app store: the relation the field owns, plus the relations
    // that point back at it through `one_field` (O2M / M2M / M2A / translations).
    getRelationsForField: (collection: string, field: string) => {
      const owned = relations.filter((r) => r.collection === collection && r.field === field);
      const inverse = relations.filter(
        (r) => r.related_collection === collection && r.meta?.one_field === field
      );
      const junctionPeers = inverse.flatMap((inv) =>
        relations.filter(
          (r) => r.collection === inv.collection && r.field === inv.meta?.junction_field
        )
      );
      return [...owned, ...inverse, ...junctionPeers];
    },
  };
  return { fieldsStore, relationsStore };
}

/** `canRead(collection, field)` over an allow-list; `'*'` grants every field. */
export function makeCanRead(readable: Record<string, readonly string[]>) {
  return (collection: string, field: string): boolean => {
    const allowed = readable[collection];
    return !!allowed && (allowed.includes('*') || allowed.includes(field));
  };
}

/** Every fixture collection fully readable (admin-like role). */
export const READ_ALL: Record<string, readonly string[]> = Object.fromEntries(
  Object.keys(NOTES_FIELDS).map((c) => [c, ['*']])
);
