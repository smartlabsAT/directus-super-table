import { describe, it, expect, vi } from 'vitest';
import { buildSearchFilter, type BuildSearchFilterArgs } from '@/utils/buildSearchFilter';
import type { Field, Filter } from '@directus/types';
import { createSearchSchemaStores, type SearchSchemaStores } from '../../fixtures/searchSchema';

/**
 * Behaviour of buildSearchFilter: the visible-field pass (top-level keys and
 * relational sub-field columns through the relational search walker), the
 * cumulative hidden-field pass, the top-level translations alias (#24) and the
 * match-nothing filter for a search no column can match.
 */

function field(partial: Partial<Field> & Pick<Field, 'field' | 'type'>): Field {
  return { collection: 'posts', meta: null, schema: null, ...partial } as Field;
}

function fieldsStore(byCollection: Record<string, Record<string, Field>>) {
  return {
    getField: vi.fn((collection: string | null, fieldKey: string) => {
      if (!collection) return null;
      return byCollection[collection]?.[fieldKey] ?? null;
    }),
  };
}

const BERG = 'Berg';
const TEXT_BERG = { _icontains: BERG };

type FixtureStores = Pick<SearchSchemaStores, 'fieldsStore' | 'relationsStore'>;

interface FixtureSearch {
  visibleFields: string[];
  query?: string;
  /** Defaults to `posts`. */
  collection?: string;
  /** Defaults to every field of `collection` in the fixture. */
  fieldsInCollection?: Field[];
  /** Omits the relations store from the args. */
  withoutRelationsStore?: boolean;
}

/** All fields of a fixture collection, typed as the Directus `Field` the layout passes. */
function fixtureFields(collection: string): Field[] {
  return createSearchSchemaStores().fieldsStore.getFieldsForCollection(
    collection
  ) as unknown as Field[];
}

/** `buildSearchFilter` over the shared search schema fixture. */
function searchWithFixture(
  search: FixtureSearch,
  stores: FixtureStores = createSearchSchemaStores()
): Filter | null {
  const collection = search.collection ?? 'posts';
  return buildSearchFilter({
    query: search.query ?? BERG,
    visibleFields: search.visibleFields,
    fieldsInCollection: search.fieldsInCollection ?? fixtureFields(collection),
    collection,
    // The fixture's field shape is the subset of `Field` the search reads.
    fieldsStore: stores.fieldsStore as unknown as BuildSearchFilterArgs['fieldsStore'],
    relationsStore: search.withoutRelationsStore
      ? undefined
      : (stores.relationsStore as unknown as BuildSearchFilterArgs['relationsStore']),
  });
}

/** The entries of the outer `_or`, or an empty list for any other shape. */
function orEntries(filter: Filter | null): Record<string, unknown>[] {
  return (filter as { _or?: Record<string, unknown>[] } | null)?._or ?? [];
}

function entriesWithKey(filter: Filter | null, key: string): Record<string, unknown>[] {
  return orEntries(filter).filter((entry) => key in entry);
}

/** Entries with a key on `root`, nested (`root`) or flat dotted (`root.sub`). */
function entriesOnRoot(filter: Filter | null, root: string): Record<string, unknown>[] {
  return orEntries(filter).filter((entry) =>
    Object.keys(entry).some((key) => key.split('.')[0] === root)
  );
}

function matchNothing(fieldKey: string): Filter {
  return { _and: [{ [fieldKey]: { _null: true } }, { [fieldKey]: { _nnull: true } }] } as Filter;
}

describe('buildSearchFilter — visible and hidden-field passes', () => {
  it('returns null for empty / whitespace-only queries', () => {
    const args = {
      visibleFields: ['name'],
      fieldsInCollection: [field({ field: 'name', type: 'string' })],
      collection: 'posts',
      fieldsStore: fieldsStore({ posts: { name: field({ field: 'name', type: 'string' }) } }),
    };
    expect(buildSearchFilter({ query: '', ...args })).toBeNull();
    expect(buildSearchFilter({ query: '   ', ...args })).toBeNull();
  });

  it('builds _icontains clause for visible string fields', () => {
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['name'],
      fieldsInCollection: [field({ field: 'name', type: 'string' })],
      collection: 'posts',
      fieldsStore: fieldsStore({ posts: { name: field({ field: 'name', type: 'string' }) } }),
    });

    expect(result).toEqual({ _or: [{ name: { _icontains: 'hello' } }] });
  });

  it('uses _eq with raw value for UUID fields when query is a valid UUID', () => {
    const validUuid = '11111111-2222-3333-4444-555555555555';
    const result = buildSearchFilter({
      query: validUuid,
      visibleFields: ['author'],
      fieldsInCollection: [field({ field: 'author', type: 'uuid' })],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: { author: field({ field: 'author', type: 'uuid' }) },
      }),
    });

    expect(result).toEqual({ _or: [{ author: { _eq: validUuid } }] });
  });

  it('uses _eq with parsed integer for integer fields when query is numeric', () => {
    const result = buildSearchFilter({
      query: '42',
      visibleFields: ['id'],
      fieldsInCollection: [field({ field: 'id', type: 'integer' })],
      collection: 'posts',
      fieldsStore: fieldsStore({ posts: { id: field({ field: 'id', type: 'integer' }) } }),
    });

    expect(result).toEqual({ _or: [{ id: { _eq: 42 } }] });
  });

  it('skips visible UUID/integer fields when input format does not match', () => {
    // 'hello' is neither a UUID nor an integer; visible UUID/integer fields
    // skip in that case (they only support _eq in Directus).
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['author', 'id', 'name'],
      fieldsInCollection: [
        field({ field: 'author', type: 'uuid' }),
        field({ field: 'id', type: 'integer' }),
        field({ field: 'name', type: 'string' }),
      ],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: {
          author: field({ field: 'author', type: 'uuid' }),
          id: field({ field: 'id', type: 'integer' }),
          name: field({ field: 'name', type: 'string' }),
        },
      }),
    });

    expect(result).toEqual({ _or: [{ name: { _icontains: 'hello' } }] });
  });

  it('builds _some clause for dot-notation translation fields', () => {
    const result = searchWithFixture({
      visibleFields: ['translations.title'],
      fieldsInCollection: [], // no hidden-pass clauses, only the visible column
    });

    expect(result).toEqual({
      _or: [{ translations: { _some: { title: { _icontains: 'Berg' } } } }],
    });
  });

  it('nests relational sub-field columns instead of sending a flat dotted key', () => {
    const result = searchWithFixture({ visibleFields: ['user_created.email'] });

    expect(result).toEqual({
      _or: [{ user_created: { email: TEXT_BERG } }, { title: TEXT_BERG }],
    });
    for (const entry of orEntries(result)) {
      expect(Object.keys(entry).some((key) => key.includes('.'))).toBe(false);
    }
  });

  it('strips language suffix and deduplicates fields across multi-language columns', () => {
    const result = searchWithFixture({
      visibleFields: ['translations.title:de-DE', 'translations.title:en-US'],
      fieldsInCollection: [],
    });

    // Both columns resolve to the same nested clause — only one clause emitted.
    expect(result).toEqual({
      _or: [{ translations: { _some: { title: { _icontains: 'Berg' } } } }],
    });
  });

  it('searches all collection text fields when no visible field is searchable', () => {
    // Visible field is unsearchable (boolean), so only the cumulative pass
    // contributes — exactly like before, but now via the cumulative path.
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['archived'],
      fieldsInCollection: [
        field({ field: 'archived', type: 'boolean' }),
        field({ field: 'name', type: 'string' }),
        field({ field: 'description', type: 'text' }),
      ],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: { archived: field({ field: 'archived', type: 'boolean' }) },
      }),
    });

    expect(result).toEqual({
      _or: [
        { name: { _icontains: 'hello' } },
        { description: { _icontains: 'hello' } },
      ],
    });
  });

  it('cumulative pass: includes hidden/non-visible fields IN ADDITION to visible ones (#24 Sub-Bug A fix)', () => {
    // The visible 'name' clause exists, AND the non-visible 'description' is
    // also searched because the cumulative pass now runs unconditionally.
    // Native `?search=` would do the same — this aligns the layout's behavior
    // with the broad coverage Directus users expect.
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['name'],
      fieldsInCollection: [
        field({ field: 'name', type: 'string' }),
        field({ field: 'description', type: 'text' }),
      ],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: { name: field({ field: 'name', type: 'string' }) },
      }),
    });

    expect(result).toEqual({
      _or: [
        { name: { _icontains: 'hello' } },
        { description: { _icontains: 'hello' } },
      ],
    });
  });

  it('cumulative pass: skips fields that the visible pass already covered (no duplicates)', () => {
    // Both 'name' and 'description' are visible AND in fieldsInCollection.
    // The cumulative pass must skip them via processedFields.
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['name', 'description'],
      fieldsInCollection: [
        field({ field: 'name', type: 'string' }),
        field({ field: 'description', type: 'text' }),
      ],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: {
          name: field({ field: 'name', type: 'string' }),
          description: field({ field: 'description', type: 'text' }),
        },
      }),
    });

    expect(result).toEqual({
      _or: [
        { name: { _icontains: 'hello' } },
        { description: { _icontains: 'hello' } },
      ],
    });
  });

  it('hidden-field fallback excludes fields with meta.hidden === true', () => {
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['archived'],
      fieldsInCollection: [
        field({ field: 'archived', type: 'boolean' }),
        field({ field: 'name', type: 'string' }),
        field({ field: 'internal', type: 'string', meta: { hidden: true } as any }),
      ],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: { archived: field({ field: 'archived', type: 'boolean' }) },
      }),
    });

    expect(result).toEqual({ _or: [{ name: { _icontains: 'hello' } }] });
  });

  it('returns a match-nothing filter when nothing produces a clause', () => {
    // A non-empty search that no column can match shows no rows (not every row).
    const result = buildSearchFilter({
      query: 'hello',
      visibleFields: ['archived'],
      fieldsInCollection: [field({ field: 'archived', type: 'boolean' })],
      collection: 'posts',
      fieldsStore: fieldsStore({
        posts: { archived: field({ field: 'archived', type: 'boolean' }) },
      }),
    });

    expect(result).toEqual(matchNothing('archived'));
  });
});

describe('buildSearchFilter — top-level translations alias (#24 Sub-Bug B fix)', () => {
  function makeStores(opts: {
    parentCollection: string;
    aliasFieldName: string;
    aliasFieldSpecial?: string[];
    translationsCollection: string;
    translationsFields: Field[];
  }) {
    const aliasField = field({
      field: opts.aliasFieldName,
      type: 'alias',
      meta: { special: opts.aliasFieldSpecial ?? ['translations'] } as any,
    });

    return {
      aliasField,
      fieldsStore: {
        getField: vi.fn((collection: string | null, fieldKey: string) => {
          if (collection === opts.parentCollection && fieldKey === opts.aliasFieldName) {
            return aliasField;
          }
          return null;
        }),
        getFieldsForCollection: vi.fn((collection: string) =>
          collection === opts.translationsCollection ? opts.translationsFields : []
        ),
      },
      relationsStore: {
        getRelationsForField: vi.fn((collection: string, fieldKey: string) => {
          if (collection === opts.parentCollection && fieldKey === opts.aliasFieldName) {
            return [
              {
                collection: opts.translationsCollection,
                related_collection: opts.parentCollection,
                meta: {
                  many_collection: opts.translationsCollection,
                  one_collection: opts.parentCollection,
                  one_field: opts.aliasFieldName,
                },
              },
            ];
          }
          return [];
        }),
      },
    };
  }

  it('emits one outer-_or clause per searchable text field (avoids _or-inside-_some Directus bug)', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'posts',
      aliasFieldName: 'translations',
      translationsCollection: 'posts_translations',
      translationsFields: [
        field({ field: 'name', type: 'string' }),
        field({ field: 'description', type: 'text' }),
      ],
    });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [
        { translations: { _some: { name: { _icontains: 'Berg' } } } },
        { translations: { _some: { description: { _icontains: 'Berg' } } } },
      ],
    });
  });

  it('emits a single clause when only one translation column is searchable', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'posts',
      aliasFieldName: 'translations',
      translationsCollection: 'posts_translations',
      translationsFields: [field({ field: 'name', type: 'string' })],
    });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [{ translations: { _some: { name: { _icontains: 'Berg' } } } }],
    });
  });

  it('works with renamed translations alias (e.g. i18n)', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'articles',
      aliasFieldName: 'i18n',
      translationsCollection: 'articles_i18n',
      translationsFields: [field({ field: 'title', type: 'string' })],
    });

    const result = buildSearchFilter({
      query: 'foo',
      visibleFields: ['i18n'],
      fieldsInCollection: [aliasField],
      collection: 'articles',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [{ i18n: { _some: { title: { _icontains: 'foo' } } } }],
    });
  });

  it('excludes M2O fields from the translations search (e.g. <parent>_id, languages_code)', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'posts',
      aliasFieldName: 'translations',
      translationsCollection: 'posts_translations',
      translationsFields: [
        field({ field: 'id', type: 'integer' }),
        field({
          field: 'posts_id',
          type: 'integer',
          meta: { special: ['m2o'] } as any,
        }),
        field({
          field: 'languages_code',
          type: 'string',
          meta: { special: ['m2o'] } as any, // string-typed M2O — must still be excluded
        }),
        field({ field: 'name', type: 'string' }),
      ],
    });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [{ translations: { _some: { name: { _icontains: 'Berg' } } } }],
    });
  });

  it('excludes hidden translation fields', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'posts',
      aliasFieldName: 'translations',
      translationsCollection: 'posts_translations',
      translationsFields: [
        field({ field: 'name', type: 'string' }),
        field({
          field: 'internal_notes',
          type: 'string',
          meta: { hidden: true } as any,
        }),
      ],
    });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [{ translations: { _some: { name: { _icontains: 'Berg' } } } }],
    });
  });

  it('excludes fields with schema.foreign_key_table even when meta.special is missing', () => {
    const { aliasField, fieldsStore, relationsStore } = makeStores({
      parentCollection: 'posts',
      aliasFieldName: 'translations',
      translationsCollection: 'posts_translations',
      translationsFields: [
        field({
          field: 'languages_code',
          type: 'string',
          meta: null,
          schema: { foreign_key_table: 'languages' } as any,
        }),
        field({ field: 'name', type: 'string' }),
      ],
    });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore,
      relationsStore,
    });

    expect(result).toEqual({
      _or: [{ translations: { _some: { name: { _icontains: 'Berg' } } } }],
    });
  });

  it('skips clause when translations collection cannot be resolved', () => {
    const aliasField = field({
      field: 'translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });
    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore: {
        getField: vi.fn().mockReturnValue(aliasField),
        getFieldsForCollection: vi.fn(),
      },
      relationsStore: { getRelationsForField: vi.fn().mockReturnValue([]) },
    });

    // No translations clause is added — but field is still marked processed,
    // so the cumulative pass does not synthesize a string clause for it.
    expect(result).toBeNull();
  });

  it('skips clause when getFieldsForCollection is not available on the store', () => {
    const aliasField = field({
      field: 'translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });
    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore: { getField: vi.fn().mockReturnValue(aliasField) }, // no getFieldsForCollection
      relationsStore: { getRelationsForField: vi.fn().mockReturnValue([]) },
    });

    expect(result).toBeNull();
  });

  it('skips translations alias when relationsStore is omitted from args', () => {
    const aliasField = field({
      field: 'translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });
    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations'],
      fieldsInCollection: [aliasField],
      collection: 'posts',
      fieldsStore: { getField: vi.fn().mockReturnValue(aliasField) },
      // relationsStore omitted — translations search opts out, no crash
    });

    expect(result).toBeNull();
  });

  it('handles multiple translations relations (e.g. translations + seo_translations)', () => {
    const translationsAlias = field({
      field: 'translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });
    const seoAlias = field({
      field: 'seo_translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });

    const fieldsByCollection: Record<string, Field[]> = {
      posts_translations: [field({ field: 'name', type: 'string' })],
      posts_seo: [field({ field: 'meta_title', type: 'string' })],
    };

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['translations', 'seo_translations'],
      fieldsInCollection: [translationsAlias, seoAlias],
      collection: 'posts',
      fieldsStore: {
        getField: vi.fn((coll: string | null, key: string) => {
          if (coll === 'posts' && key === 'translations') return translationsAlias;
          if (coll === 'posts' && key === 'seo_translations') return seoAlias;
          return null;
        }),
        getFieldsForCollection: vi.fn((coll: string) => fieldsByCollection[coll] ?? []),
      },
      relationsStore: {
        getRelationsForField: vi.fn((coll: string, key: string) => {
          if (coll === 'posts' && key === 'translations') {
            return [
              {
                collection: 'posts_translations',
                meta: { many_collection: 'posts_translations' },
              },
            ];
          }
          if (coll === 'posts' && key === 'seo_translations') {
            return [
              {
                collection: 'posts_seo',
                meta: { many_collection: 'posts_seo' },
              },
            ];
          }
          return [];
        }),
      },
    });

    expect(result).toEqual({
      _or: [
        { translations: { _some: { name: { _icontains: 'Berg' } } } },
        { seo_translations: { _some: { meta_title: { _icontains: 'Berg' } } } },
      ],
    });
  });

  it('combines translations clauses with visible string clauses and cumulative hidden ones', () => {
    const translationsAlias = field({
      field: 'translations',
      type: 'alias',
      meta: { special: ['translations'] } as any,
    });
    const codeField = field({ field: 'code', type: 'string' });
    const internalField = field({ field: 'internal', type: 'string' });

    const result = buildSearchFilter({
      query: 'Berg',
      visibleFields: ['code', 'translations'],
      fieldsInCollection: [codeField, translationsAlias, internalField],
      collection: 'posts',
      fieldsStore: {
        getField: vi.fn((coll: string | null, key: string) => {
          if (coll === 'posts' && key === 'code') return codeField;
          if (coll === 'posts' && key === 'translations') return translationsAlias;
          return null;
        }),
        getFieldsForCollection: vi.fn(() => [
          field({ field: 'name', type: 'string' }),
          field({ field: 'body', type: 'text' }),
        ]),
      },
      relationsStore: {
        getRelationsForField: vi.fn(() => [
          { collection: 'posts_translations', meta: { many_collection: 'posts_translations' } },
        ]),
      },
    });

    expect(result).toEqual({
      _or: [
        { code: { _icontains: 'Berg' } },
        { translations: { _some: { name: { _icontains: 'Berg' } } } },
        { translations: { _some: { body: { _icontains: 'Berg' } } } },
        { internal: { _icontains: 'Berg' } },
      ],
    });
  });
});

describe('buildSearchFilter — relational sub-field columns', () => {
  it('keeps sub-fields of the same root as separate _or entries', () => {
    const result = searchWithFixture({
      visibleFields: ['user_created.email', 'user_created.first_name'],
    });

    // One merged object under `user_created` would AND the conditions.
    expect(entriesWithKey(result, 'user_created')).toEqual([
      { user_created: { email: TEXT_BERG } },
      { user_created: { first_name: TEXT_BERG } },
    ]);
  });

  it('skips an unsearchable sub-field column but keeps the other clauses', () => {
    const result = searchWithFixture({
      visibleFields: ['title', 'user_created.last_access', 'user_created.email'],
    });

    expect(orEntries(result)).toContainEqual({ title: TEXT_BERG });
    expect(orEntries(result)).toContainEqual({ user_created: { email: TEXT_BERG } });
    expect(JSON.stringify(result)).not.toContain('last_access');
  });

  it('does not truncate M2A column keys at the scope colon', () => {
    const result = searchWithFixture({ visibleFields: ['treatment.item:service.name'] });

    expect(orEntries(result)).toContainEqual({
      treatment: { _some: { 'item:service': { name: TEXT_BERG } } },
    });
    expect(entriesWithKey(result, 'treatment.item')).toEqual([]);
  });

  it('skips dotted columns when relationsStore is omitted', () => {
    const result = searchWithFixture({
      visibleFields: ['title', 'user_created.email'],
      withoutRelationsStore: true,
    });

    expect(orEntries(result)).toContainEqual({ title: TEXT_BERG });
    expect(entriesOnRoot(result, 'user_created')).toEqual([]);
  });

  it('does not turn a key that ends on an M2A scope into an unscoped item search', () => {
    const result = searchWithFixture({ visibleFields: ['treatment.item:service'] });

    expect(entriesOnRoot(result, 'treatment')).toEqual([]);
  });

  it('does not search a top-level polymorphic item key on the junction collection', () => {
    const result = searchWithFixture({
      collection: 'posts_treatment',
      visibleFields: ['item:service'],
    });

    expect(entriesWithKey(result, 'item')).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('"item"');
  });

  describe('Directus virtual fields ($-prefixed, e.g. $thumbnail)', () => {
    // The Studio adds `$thumbnail` to the fields store of `directus_files`.
    const thumbnail = field({
      collection: 'directus_files',
      field: '$thumbnail',
      type: 'integer',
      meta: { hidden: false, special: ['no-data'] } as any,
    });

    it('skips a virtual field in the hidden-field pass', () => {
      const result = searchWithFixture({
        collection: 'directus_files',
        visibleFields: ['title'],
        fieldsInCollection: [...fixtureFields('directus_files'), thumbnail],
        query: '42',
      });

      expect(result).toEqual({ _or: [{ title: { _icontains: '42' } }] });
      expect(JSON.stringify(result)).not.toContain('$thumbnail');
    });

    it('skips a visible virtual column', () => {
      const stores = createSearchSchemaStores();
      const withThumbnail: FixtureStores = {
        relationsStore: stores.relationsStore,
        fieldsStore: {
          getField: (collection, fieldKey) =>
            collection === 'directus_files' && fieldKey === '$thumbnail'
              ? (thumbnail as unknown as ReturnType<typeof stores.fieldsStore.getField>)
              : stores.fieldsStore.getField(collection, fieldKey),
          getFieldsForCollection: stores.fieldsStore.getFieldsForCollection,
        },
      };
      const result = searchWithFixture(
        {
          collection: 'directus_files',
          visibleFields: ['$thumbnail', 'title'],
          fieldsInCollection: [...fixtureFields('directus_files'), thumbnail],
          query: '42',
        },
        withThumbnail
      );

      expect(result).toEqual({ _or: [{ title: { _icontains: '42' } }] });
    });
  });

  it('emits identical clauses once', () => {
    const result = searchWithFixture({
      visibleFields: ['translations.title:de-DE', 'translations.title:en-US', 'translations.title'],
    });

    expect(entriesWithKey(result, 'translations')).toEqual([
      { translations: { _some: { title: TEXT_BERG } } },
    ]);
  });

  it('skips a concealed top-level text field', () => {
    // `directus_users.token` is a string field with `meta.special: ['conceal']`.
    const result = searchWithFixture({
      collection: 'directus_users',
      visibleFields: ['token', 'email'],
    });

    expect(entriesWithKey(result, 'token')).toEqual([]);
    expect(result).toEqual({ _or: [{ email: TEXT_BERG }, { first_name: TEXT_BERG }] });
  });

  it('skips a concealed text field in the hidden-field pass', () => {
    // `token` is not a visible column, only part of `fieldsInCollection`.
    const result = searchWithFixture({ collection: 'directus_users', visibleFields: ['email'] });

    expect(entriesWithKey(result, 'token')).toEqual([]);
    expect(result).toEqual({ _or: [{ email: TEXT_BERG }, { first_name: TEXT_BERG }] });
  });

  it('does not search a polymorphic item field in the hidden-field pass', () => {
    // Junction whose item field is not hidden in the data model.
    const fieldsInCollection = fixtureFields('posts_treatment').map((junctionField) =>
      junctionField.field === 'item'
        ? ({ ...junctionField, meta: { ...junctionField.meta, hidden: false } } as Field)
        : junctionField
    );
    const result = searchWithFixture({
      collection: 'posts_treatment',
      visibleFields: ['item:service.name'],
      fieldsInCollection,
      query: '12',
    });

    expect(orEntries(result)).toContainEqual({ 'item:service': { name: { _icontains: '12' } } });
    expect(entriesWithKey(result, 'item')).toEqual([]);
  });

  it('does not send an out-of-range integer that would break the text clauses', () => {
    // A 13-digit EAN exceeds the PostgreSQL `integer` range of `posts.id` and `topics.id`.
    const ean = '4006381333931';
    const result = searchWithFixture({ query: ean, visibleFields: ['title', 'id', 'topic.id'] });

    expect(orEntries(result)).toContainEqual({ title: { _icontains: ean } });
    expect(JSON.stringify(result)).not.toContain('"_eq"');
  });

  describe('a search no column can match (match-nothing filter)', () => {
    const ownerRelation = {
      collection: 'docs',
      field: 'owner',
      related_collection: 'directus_users',
      meta: { one_field: null },
    };
    const docsId = field({
      collection: 'docs',
      field: 'id',
      type: 'integer',
      schema: { is_primary_key: true, data_type: 'integer' } as any,
    });
    const docsCreated = field({
      collection: 'docs',
      field: 'created',
      type: 'timestamp',
      schema: { is_primary_key: false, data_type: 'timestamp with time zone' } as any,
    });
    const docsOwner = field({
      collection: 'docs',
      field: 'owner',
      type: 'uuid',
      meta: { special: ['m2o'] } as any,
      schema: { is_primary_key: false, data_type: 'uuid' } as any,
    });
    const docsBlocks = field({
      collection: 'docs',
      field: 'blocks',
      type: 'alias',
      meta: { special: ['o2m'] } as any,
    });
    const usersId = field({
      collection: 'directus_users',
      field: 'id',
      type: 'uuid',
      schema: { is_primary_key: true, data_type: 'uuid' } as any,
    });

    function searchDocs(query: string, fieldsInCollection: Field[]): Filter | null {
      return buildSearchFilter({
        query,
        // `owner.id` is walkable, but its uuid leaf cannot match a text query.
        visibleFields: ['owner.id'],
        fieldsInCollection,
        collection: 'docs',
        fieldsStore: fieldsStore({
          docs: { id: docsId, created: docsCreated, owner: docsOwner, blocks: docsBlocks },
          directus_users: { id: usersId },
        }),
        relationsStore: {
          getRelationsForField: vi.fn((collection: string, fieldKey: string) =>
            collection === 'docs' && fieldKey === 'owner' ? [ownerRelation] : []
          ),
        },
      });
    }

    it('contradicts on the primary key', () => {
      expect(searchDocs('Berg', [docsCreated, docsOwner, docsId])).toEqual(matchNothing('id'));
    });

    it('contradicts on the first non-alias field when the primary key is not readable', () => {
      expect(searchDocs('Berg', [docsBlocks, docsCreated])).toEqual(matchNothing('created'));
    });

    it('keeps a concealed field as the contradiction target', () => {
      // `_null` / `_nnull` are allowed on concealed fields (Ruling 8).
      const docsSecret = field({
        collection: 'docs',
        field: 'secret',
        type: 'string',
        meta: { special: ['conceal'] } as any,
        schema: { is_primary_key: false, data_type: 'character varying' } as any,
      });
      expect(searchDocs('Berg', [docsBlocks, docsSecret])).toEqual(matchNothing('secret'));
    });

    it('never picks a virtual field as the contradiction target', () => {
      const docsThumbnail = field({
        collection: 'docs',
        field: '$thumbnail',
        type: 'integer',
        meta: { hidden: false, special: ['no-data'] } as any,
      });
      expect(searchDocs('Berg', [docsThumbnail, docsCreated])).toEqual(matchNothing('created'));
      expect(searchDocs('Berg', [docsThumbnail])).toBeNull();
    });

    it('skips malformed field entries instead of throwing', () => {
      const malformed = [null, { type: 'integer' }, { field: 42, type: 'string' }] as any[];
      expect(searchDocs('Berg', [...malformed, docsCreated])).toEqual(matchNothing('created'));
      expect(searchDocs('Berg', malformed)).toBeNull();
    });

    it('returns null when the collection has only alias fields', () => {
      expect(searchDocs('Berg', [docsBlocks])).toBeNull();
    });

    it('returns null for an empty query', () => {
      expect(searchDocs('', [docsCreated, docsId])).toBeNull();
      expect(searchDocs('   ', [docsCreated, docsId])).toBeNull();
    });
  });

  describe('store failures (isolated per field)', () => {
    it('skips only the field whose getField throws', () => {
      const stores = createSearchSchemaStores();
      const throwingTitle: FixtureStores = {
        relationsStore: stores.relationsStore,
        fieldsStore: {
          getField: (collection, fieldKey) => {
            if (collection === 'posts' && fieldKey === 'title') throw new Error('not loaded');
            return stores.fieldsStore.getField(collection, fieldKey);
          },
          getFieldsForCollection: stores.fieldsStore.getFieldsForCollection,
        },
      };
      const summary = field({ field: 'summary', type: 'text' });

      let result: Filter | null = null;
      expect(() => {
        result = searchWithFixture(
          {
            visibleFields: ['title', 'user_created.email'],
            fieldsInCollection: [...fixtureFields('posts'), summary],
          },
          throwingTitle
        );
      }).not.toThrow();

      expect(orEntries(result)).toContainEqual({ user_created: { email: TEXT_BERG } });
      expect(orEntries(result)).toContainEqual({ summary: TEXT_BERG });
      expect(entriesWithKey(result, 'title')).toEqual([]);
    });

    it('skips the translations alias when getFieldsForCollection throws', () => {
      const stores = createSearchSchemaStores();
      const throwingList: FixtureStores = {
        relationsStore: stores.relationsStore,
        fieldsStore: {
          getField: stores.fieldsStore.getField,
          getFieldsForCollection: () => {
            throw new Error('not loaded');
          },
        },
      };

      let result: Filter | null = null;
      expect(() => {
        result = searchWithFixture({ visibleFields: ['translations', 'title'] }, throwingList);
      }).not.toThrow();

      expect(result).toEqual({ _or: [{ title: TEXT_BERG }] });
    });
  });
});
