/**
 * Schema fixture for the relational search walker (`relationalSearchClause`)
 * and `buildSearchFilter`. Field and relation shapes mirror what the Directus
 * app stores hold on PostgreSQL (alias fields have `schema: null`, junction
 * fields created by the relational wizard carry no `special`).
 *
 * The relations store follows the Directus app rule of
 * `relationsStore.getRelationsForField(collection, field)`: every relation
 * owned by the field (`collection === c && field === f`) or pointing back at
 * it (`related_collection === c && meta.one_field === f`); when the first
 * match names a `meta.junction_field`, the junction relation behind it is
 * appended, but only when it points back (its `meta.junction_field` equals the
 * first match's `field`), as Directus core does. That is how an M2M / M2A
 * alias exposes both junction sides.
 */
import { createDescribeHop } from '@/utils/describeHop';
import type { DescribeHop } from '@/utils/resolveRelationalPath';

export interface SearchSchemaField {
  collection: string;
  field: string;
  name: string;
  type: string;
  schema: {
    data_type: string;
    is_primary_key: boolean;
    foreign_key_table: string | null;
  } | null;
  meta: {
    special: string[] | null;
    hidden: boolean;
    options: Record<string, unknown> | null;
  } | null;
}

export interface SearchSchemaRelation {
  collection: string;
  field: string;
  related_collection: string | null;
  meta: {
    many_collection: string;
    many_field: string;
    one_collection: string | null;
    one_field: string | null;
    one_collection_field: string | null;
    one_allowed_collections: string[] | null;
    junction_field: string | null;
  };
}

export interface SearchSchemaOptions {
  /** `'<collection>.<field>'` keys the fields store omits (simulates a restricted role). */
  hiddenFields?: string[];
  /** Drops the polymorphic M2A relation (`posts_treatment.item`), as Directus does for a role that cannot read every target. */
  hidePolymorphicRelation?: boolean;
  /**
   * Keeps the polymorphic M2A relation but drops its back-reference
   * (`meta.junction_field`), so the alias lookup `getRelationsForField('posts', 'treatment')`
   * no longer appends it; the junction lookup `('posts_treatment', 'item')` still finds it.
   */
  asymmetricPolymorphicRelation?: boolean;
  /** Makes the named store throw on every call (simulates an unloaded store during app boot). */
  throwOn?: 'fields' | 'relations';
}

export interface SearchSchemaStores {
  fieldsStore: {
    getField: (collection: string, field: string) => SearchSchemaField | null;
    getFieldsForCollection: (collection: string) => SearchSchemaField[];
  };
  relationsStore: {
    getRelationsForField: (collection: string, field: string) => SearchSchemaRelation[];
  };
  describeHop: DescribeHop;
}

/** PostgreSQL `data_type` reported by Directus for each field type used here. */
const PG_DATA_TYPE: Record<string, string> = {
  integer: 'integer',
  string: 'character varying',
  text: 'text',
  uuid: 'uuid',
  hash: 'character varying',
  timestamp: 'timestamp with time zone',
};

const ALIAS_TYPE = 'alias';
const POLYMORPHIC_RELATION_KEY = 'posts_treatment.item';

interface FieldSpec {
  type: string;
  special?: string[];
  primaryKey?: boolean;
  foreignKeyTable?: string;
  hidden?: boolean;
}

function makeField(collection: string, field: string, spec: FieldSpec): SearchSchemaField {
  const isAlias = spec.type === ALIAS_TYPE;
  return {
    collection,
    field,
    name: field,
    type: spec.type,
    schema: isAlias
      ? null
      : {
          data_type: PG_DATA_TYPE[spec.type] ?? spec.type,
          is_primary_key: spec.primaryKey === true,
          foreign_key_table: spec.foreignKeyTable ?? null,
        },
    meta: {
      special: spec.special ?? null,
      hidden: spec.hidden === true,
      options: null,
    },
  };
}

const INTEGER_PK: FieldSpec = { type: 'integer', primaryKey: true };
const UUID_PK: FieldSpec = { type: 'uuid', primaryKey: true };

/** Translations junction columns shared by every `<parent>_translations`-style collection. */
function translationsJunction(parentFk: string, parent: string): Record<string, FieldSpec> {
  return {
    id: INTEGER_PK,
    [parentFk]: { type: 'integer', foreignKeyTable: parent, hidden: true },
    languages_code: { type: 'string', foreignKeyTable: 'languages', hidden: true },
  };
}

const SCHEMA: Record<string, Record<string, FieldSpec>> = {
  posts: {
    id: INTEGER_PK,
    title: { type: 'string' },
    user_created: { type: 'uuid', special: ['user-created'], foreignKeyTable: 'directus_users' },
    topic: { type: 'integer', special: ['m2o'], foreignKeyTable: 'topics' },
    cover: { type: 'uuid', special: ['file'], foreignKeyTable: 'directus_files' },
    blocks: { type: ALIAS_TYPE, special: ['o2m'] },
    tags: { type: ALIAS_TYPE, special: ['m2m'] },
    gallery: { type: ALIAS_TYPE, special: ['files'] },
    translations: { type: ALIAS_TYPE, special: ['translations'] },
    i18n: { type: ALIAS_TYPE, special: ['translations'] },
    treatment: { type: ALIAS_TYPE, special: ['m2a'] },
  },
  directus_users: {
    id: UUID_PK,
    email: { type: 'string' },
    first_name: { type: 'string' },
    password: { type: 'hash', special: ['hash', 'conceal'] },
    last_access: { type: 'timestamp' },
    token: { type: 'string', special: ['conceal'] },
  },
  directus_files: {
    id: UUID_PK,
    title: { type: 'string' },
  },
  topics: {
    id: INTEGER_PK,
    name: { type: 'string' },
    translations: { type: ALIAS_TYPE, special: ['translations'] },
  },
  topics_translations: {
    ...translationsJunction('topics_id', 'topics'),
    title: { type: 'string' },
  },
  blocks: {
    id: INTEGER_PK,
    post_id: { type: 'integer', special: ['m2o'], foreignKeyTable: 'posts' },
    content_block_id: { type: 'integer', special: ['m2o'], foreignKeyTable: 'content_block' },
  },
  content_block: {
    id: INTEGER_PK,
    name: { type: 'string' },
  },
  tags: {
    id: INTEGER_PK,
    name: { type: 'string' },
  },
  posts_tags: {
    id: INTEGER_PK,
    posts_id: { type: 'integer', foreignKeyTable: 'posts', hidden: true },
    tags_id: { type: 'integer', foreignKeyTable: 'tags', hidden: true },
  },
  posts_files: {
    id: INTEGER_PK,
    posts_id: { type: 'integer', foreignKeyTable: 'posts', hidden: true },
    directus_files_id: { type: 'uuid', foreignKeyTable: 'directus_files', hidden: true },
  },
  posts_translations: {
    ...translationsJunction('posts_id', 'posts'),
    title: { type: 'string' },
    body: { type: 'text' },
  },
  posts_i18n: {
    ...translationsJunction('posts_id', 'posts'),
    title: { type: 'string' },
    body: { type: 'text' },
  },
  posts_treatment: {
    id: INTEGER_PK,
    posts_id: { type: 'integer', foreignKeyTable: 'posts', hidden: true },
    item: { type: 'string', hidden: true },
    collection: { type: 'string', hidden: true },
  },
  // Reaches the M2A junction through a plain m2o (no m2a alias hop on the way).
  treatment_notes: {
    id: INTEGER_PK,
    entry: { type: 'integer', special: ['m2o'], foreignKeyTable: 'posts_treatment' },
    note: { type: 'string' },
  },
  service: {
    id: INTEGER_PK,
    name: { type: 'string' },
    // Same name as the junction's M2A item field, but an ordinary column here:
    // `treatment.item:service.item` stays searchable, which pins that the
    // walker's remembered item field is keyed to the junction collection.
    item: { type: 'string' },
    translations: { type: ALIAS_TYPE, special: ['translations'] },
  },
  service_translations: {
    ...translationsJunction('service_id', 'service'),
    label: { type: 'string' },
  },
};

interface RelationSpec {
  related?: string | null;
  oneField?: string;
  junctionField?: string;
  oneCollectionField?: string;
  oneAllowedCollections?: string[];
}

function makeRelation(collection: string, field: string, spec: RelationSpec): SearchSchemaRelation {
  const related = spec.related ?? null;
  return {
    collection,
    field,
    related_collection: related,
    meta: {
      many_collection: collection,
      many_field: field,
      one_collection: related,
      one_field: spec.oneField ?? null,
      one_collection_field: spec.oneCollectionField ?? null,
      one_allowed_collections: spec.oneAllowedCollections ?? null,
      junction_field: spec.junctionField ?? null,
    },
  };
}

/** Relations keyed by `'<collection>.<field>'` of their many side. */
const RELATIONS: Record<string, RelationSpec> = {
  // M2O / user-created / file
  'posts.user_created': { related: 'directus_users' },
  'posts.topic': { related: 'topics' },
  'posts.cover': { related: 'directus_files' },
  // O2M posts.blocks and its M2O chain
  'blocks.post_id': { related: 'posts', oneField: 'blocks' },
  'blocks.content_block_id': { related: 'content_block' },
  // M2M posts.tags
  'posts_tags.posts_id': { related: 'posts', oneField: 'tags', junctionField: 'tags_id' },
  'posts_tags.tags_id': { related: 'tags', junctionField: 'posts_id' },
  // Files posts.gallery
  'posts_files.posts_id': {
    related: 'posts',
    oneField: 'gallery',
    junctionField: 'directus_files_id',
  },
  'posts_files.directus_files_id': { related: 'directus_files', junctionField: 'posts_id' },
  // Translations posts.translations / posts.i18n / topics.translations / service.translations
  'posts_translations.posts_id': {
    related: 'posts',
    oneField: 'translations',
    junctionField: 'languages_code',
  },
  'posts_translations.languages_code': { related: 'languages', junctionField: 'posts_id' },
  'posts_i18n.posts_id': { related: 'posts', oneField: 'i18n', junctionField: 'languages_code' },
  'posts_i18n.languages_code': { related: 'languages', junctionField: 'posts_id' },
  'topics_translations.topics_id': {
    related: 'topics',
    oneField: 'translations',
    junctionField: 'languages_code',
  },
  'topics_translations.languages_code': { related: 'languages', junctionField: 'topics_id' },
  'service_translations.service_id': {
    related: 'service',
    oneField: 'translations',
    junctionField: 'languages_code',
  },
  'service_translations.languages_code': { related: 'languages', junctionField: 'service_id' },
  // M2A posts.treatment: parent relation + polymorphic item relation
  'treatment_notes.entry': { related: 'posts_treatment' },
  'posts_treatment.posts_id': { related: 'posts', oneField: 'treatment', junctionField: 'item' },
  [POLYMORPHIC_RELATION_KEY]: {
    related: null,
    junctionField: 'posts_id',
    oneCollectionField: 'collection',
    oneAllowedCollections: ['service'],
  },
};

function storeNotLoaded(store: string): Error {
  return new Error(`${store} store not loaded`);
}

export function createSearchSchemaStores(options: SearchSchemaOptions = {}): SearchSchemaStores {
  const hidden = new Set(options.hiddenFields ?? []);

  const fields = new Map<string, SearchSchemaField>();
  for (const [collection, specs] of Object.entries(SCHEMA)) {
    for (const [field, spec] of Object.entries(specs)) {
      const key = `${collection}.${field}`;
      if (!hidden.has(key)) fields.set(key, makeField(collection, field, spec));
    }
  }

  const relations: SearchSchemaRelation[] = Object.entries(RELATIONS)
    .filter(([key]) => !(options.hidePolymorphicRelation && key === POLYMORPHIC_RELATION_KEY))
    .map(([key, spec]) => {
      const [collection, field] = key.split('.') as [string, string];
      const dropBackReference =
        options.asymmetricPolymorphicRelation && key === POLYMORPHIC_RELATION_KEY;
      return makeRelation(
        collection,
        field,
        dropBackReference ? { ...spec, junctionField: undefined } : spec
      );
    });

  const fieldsStore: SearchSchemaStores['fieldsStore'] = {
    getField(collection, field) {
      if (options.throwOn === 'fields') throw storeNotLoaded('fields');
      return fields.get(`${collection}.${field}`) ?? null;
    },
    getFieldsForCollection(collection) {
      if (options.throwOn === 'fields') throw storeNotLoaded('fields');
      return [...fields.values()].filter((f) => f.collection === collection);
    },
  };

  const relationsStore: SearchSchemaStores['relationsStore'] = {
    getRelationsForField(collection, field) {
      if (options.throwOn === 'relations') throw storeNotLoaded('relations');
      const matches = relations.filter(
        (r) =>
          (r.collection === collection && r.field === field) ||
          (r.related_collection === collection && r.meta.one_field === field)
      );
      const first = matches[0];
      const junctionField = first?.meta.junction_field;
      if (first && junctionField) {
        const junction = relations.find(
          (r) =>
            r.collection === first.collection &&
            r.field === junctionField &&
            r.meta.junction_field === first.field
        );
        if (junction) matches.push(junction);
      }
      return matches;
    },
  };

  return {
    fieldsStore,
    relationsStore,
    describeHop: createDescribeHop(fieldsStore, relationsStore),
  };
}
