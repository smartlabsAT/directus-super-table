import { describe, it, expect } from 'vitest';
import {
  buildRelationalSearchClause,
  isPolymorphicItemField,
  parseSearchTerm,
  searchConditionForField,
  type SearchTerm,
} from '@/utils/relationalSearchClause';
import { createSearchSchemaStores, type SearchSchemaOptions } from '../../fixtures/searchSchema';

const UUID = '11111111-2222-3333-4444-555555555555';
const BERG = parseSearchTerm('Berg') as SearchTerm;
const TEXT_BERG = { _icontains: 'Berg' };

function term(query: string): SearchTerm {
  const parsed = parseSearchTerm(query);
  if (!parsed) throw new Error(`expected a search term for "${query}"`);
  return parsed;
}

function clause(path: string, options?: SearchSchemaOptions, searchTerm: SearchTerm = BERG) {
  return clauseOn('posts', path, options, searchTerm);
}

/** Same as `clause`, for a view on another collection (e.g. the M2A junction itself). */
function clauseOn(
  collection: string,
  path: string,
  options?: SearchSchemaOptions,
  searchTerm: SearchTerm = BERG
) {
  const { fieldsStore, relationsStore, describeHop } = createSearchSchemaStores(options);
  return buildRelationalSearchClause({
    collection,
    path,
    term: searchTerm,
    fieldsStore,
    relationsStore,
    describeHop,
  });
}

function countSome(value: unknown): number {
  return (JSON.stringify(value).match(/"_some"/g) ?? []).length;
}

describe('parseSearchTerm', () => {
  it('returns null for empty and whitespace-only input', () => {
    expect(parseSearchTerm('')).toBeNull();
    expect(parseSearchTerm('  ')).toBeNull();
  });

  it('trims the query and keeps plain text as text only', () => {
    expect(parseSearchTerm('  Berg ')).toEqual({ text: 'Berg', uuid: null, integer: null });
  });

  it('parses an all-digit query as integer', () => {
    expect(parseSearchTerm(' 42 ')).toEqual({ text: '42', uuid: null, integer: 42 });
  });

  it('recognises a full UUID', () => {
    expect(parseSearchTerm(` ${UUID} `)).toEqual({ text: UUID, uuid: UUID, integer: null });
  });
});

describe('searchConditionForField', () => {
  it.each(['string', 'text'])('searches %s fields with _icontains', (type) => {
    expect(searchConditionForField({ type }, BERG)).toEqual(TEXT_BERG);
  });

  it('matches uuid fields only with a full UUID', () => {
    const field = { type: 'uuid', schema: { data_type: 'uuid' } };
    expect(searchConditionForField(field, BERG)).toBeNull();
    expect(searchConditionForField(field, term(UUID))).toEqual({ _eq: UUID });
  });

  it('matches integer fields only with an all-digit query', () => {
    const field = { type: 'integer', schema: { data_type: 'integer' } };
    expect(searchConditionForField(field, term('42'))).toEqual({ _eq: 42 });
    expect(searchConditionForField(field, BERG)).toBeNull();
  });

  it('keeps _eq within the range of a PostgreSQL integer column', () => {
    const field = { type: 'integer', schema: { data_type: 'integer' } };
    expect(searchConditionForField(field, term('2147483647'))).toEqual({ _eq: 2147483647 });
    expect(searchConditionForField(field, term('2147483648'))).toBeNull();
    expect(searchConditionForField(field, term('4006381333931'))).toBeNull();
  });

  it('keeps _eq within the range of a smallint column', () => {
    const field = { type: 'integer', schema: { data_type: 'smallint' } };
    expect(searchConditionForField(field, term('32767'))).toEqual({ _eq: 32767 });
    expect(searchConditionForField(field, term('40000'))).toBeNull();
  });

  it.each([
    ['int2', '40000'],
    ['int4', '2147483648'],
    ['SMALLINT', '40000'],
  ])('applies the range of data_type %s (case-insensitive)', (dataType, query) => {
    const field = { type: 'integer', schema: { data_type: dataType } };
    expect(searchConditionForField(field, term(query))).toBeNull();
  });

  it('applies no 32-bit limit to a MySQL int column', () => {
    const field = { type: 'integer', schema: { data_type: 'int' } };
    expect(searchConditionForField(field, term('3000000000'))).toEqual({ _eq: 3000000000 });
  });

  it('applies no 32-bit limit when the schema is unknown', () => {
    expect(searchConditionForField({ type: 'integer' }, term('3000000000'))).toEqual({
      _eq: 3000000000,
    });
    expect(searchConditionForField({ type: 'integer', schema: null }, term('3000000000'))).toEqual({
      _eq: 3000000000,
    });
  });

  it('never sends an integer beyond Number.MAX_SAFE_INTEGER', () => {
    expect(searchConditionForField({ type: 'integer' }, term('9007199254740993'))).toBeNull();
  });

  it('still searches a long number as text in a string field', () => {
    expect(searchConditionForField({ type: 'string' }, term('4006381333931'))).toEqual({
      _icontains: '4006381333931',
    });
  });

  it.each([
    'bigInteger',
    'float',
    'decimal',
    'csv',
    'timestamp',
    'hash',
    'json',
    'boolean',
    'alias',
  ])('returns null for %s fields', (type) => {
    expect(searchConditionForField({ type }, BERG)).toBeNull();
    expect(searchConditionForField({ type }, term('42'))).toBeNull();
    expect(searchConditionForField({ type }, term(UUID))).toBeNull();
  });

  it('returns null for concealed fields', () => {
    expect(
      searchConditionForField({ type: 'string', meta: { special: ['conceal'] } }, BERG)
    ).toBeNull();
    expect(
      searchConditionForField({ type: 'integer', meta: { special: ['conceal'] } }, term('42'))
    ).toBeNull();
  });
});

describe('buildRelationalSearchClause', () => {
  describe('to-one hops', () => {
    it('nests an m2o sub-field', () => {
      expect(clause('user_created.email')).toEqual({ user_created: { email: TEXT_BERG } });
    });

    it('skips non-text m2o leaves for a text query', () => {
      expect(clause('user_created.last_access')).toBeNull();
      expect(clause('user_created.password')).toBeNull();
      expect(clause('user_created.token')).toBeNull();
      expect(clause('user_created.id')).toBeNull();
    });

    it('matches a uuid leaf with a UUID query', () => {
      expect(clause('user_created.id', undefined, term(UUID))).toEqual({
        user_created: { id: { _eq: UUID } },
      });
    });

    it('nests a single-file sub-field', () => {
      expect(clause('cover.title')).toEqual({ cover: { title: TEXT_BERG } });
    });
  });

  describe('to-many hops', () => {
    it('wraps an o2m first hop in _some and nests the m2o chain below it', () => {
      const result = clause('blocks.content_block_id.name');
      expect(result).toEqual({
        blocks: { _some: { content_block_id: { name: TEXT_BERG } } },
      });
      expect(countSome(result)).toBe(1);
    });

    it('wraps an m2m first hop in _some', () => {
      expect(clause('tags.tags_id.name')).toEqual({
        tags: { _some: { tags_id: { name: TEXT_BERG } } },
      });
    });

    it('wraps a translations first hop in _some', () => {
      expect(clause('translations.title')).toEqual({
        translations: { _some: { title: TEXT_BERG } },
      });
    });

    it('ignores a language suffix on the leaf', () => {
      expect(clause('translations.title:de-DE')).toEqual({
        translations: { _some: { title: TEXT_BERG } },
      });
    });

    it('supports a renamed translations alias', () => {
      expect(clause('i18n.body')).toEqual({ i18n: { _some: { body: TEXT_BERG } } });
    });

    it('skips an integer translations leaf for a text query', () => {
      expect(clause('translations.id')).toBeNull();
    });

    it('nests a to-many hop below the first segment without _some', () => {
      const result = clause('topic.translations.title');
      expect(result).toEqual({ topic: { translations: { title: TEXT_BERG } } });
      expect(countSome(result)).toBe(0);
    });
  });

  describe('m2a hops', () => {
    it('emits the scope key verbatim and continues on the target collection', () => {
      expect(clause('treatment.item:service.name')).toEqual({
        treatment: { _some: { 'item:service': { name: TEXT_BERG } } },
      });
    });

    it('searches a junction field without a scope', () => {
      expect(clause('treatment.collection')).toEqual({
        treatment: { _some: { collection: TEXT_BERG } },
      });
    });

    it('walks translations behind a scope and strips the leaf language suffix', () => {
      expect(clause('treatment.item:service.translations.label:de-DE')).toEqual({
        treatment: { _some: { 'item:service': { translations: { label: TEXT_BERG } } } },
      });
    });

    it('returns null for a scope outside one_allowed_collections', () => {
      expect(clause('treatment.item:other.name')).toBeNull();
      // `tags.name` exists and is readable, so only the allow-list rejects it.
      expect(clause('treatment.item:tags.name')).toBeNull();
    });

    it('returns null for a path that ends on the scope', () => {
      // A trailing scope is read as leaf `item` (suffix `:service`) on `posts_treatment`
      // and rejected by the polymorphic-leaf guard.
      expect(clause('treatment.item:service')).toBeNull();
      expect(clause('treatment.item:other')).toBeNull();
    });

    it('searches a target column that shares the junction item field name', () => {
      expect(clause('treatment.item:service.item')).toEqual({
        treatment: { _some: { 'item:service': { item: TEXT_BERG } } },
      });
    });

    it('returns null for a bare polymorphic item leaf', () => {
      expect(clause('treatment.item')).toBeNull();
      expect(clause('treatment.item', undefined, term('123'))).toBeNull();
    });

    it('still searches the junction parent key, whose lookup also returns the item relation', () => {
      // getRelationsForField('posts_treatment', 'posts_id') appends the polymorphic `item`
      // relation; only a relation owned by the leaf itself marks it as an item field.
      expect(clause('treatment.posts_id', undefined, term('42'))).toEqual({
        treatment: { _some: { posts_id: { _eq: 42 } } },
      });
    });

    it('returns null for a polymorphic item leaf below the first hop', () => {
      expect(clause('blocks.post_id.treatment.item', undefined, term('123'))).toBeNull();
      expect(clause('blocks.post_id.treatment.item')).toBeNull();
    });

    it('returns null for the item leaf after an m2a hop when the polymorphic relation is hidden', () => {
      const options = { hidePolymorphicRelation: true };
      expect(clause('treatment.item', options)).toBeNull();
      expect(clause('treatment.item', options, term('123'))).toBeNull();
      expect(clause('blocks.post_id.treatment.item', options, term('123'))).toBeNull();
      expect(clause('treatment.collection', options)).toEqual({
        treatment: { _some: { collection: TEXT_BERG } },
      });
    });

    it('returns null for an item leaf reached without an m2a hop (relation test)', () => {
      expect(clauseOn('treatment_notes', 'entry.item')).toBeNull();
      expect(clauseOn('treatment_notes', 'entry.item', undefined, term('123'))).toBeNull();
      expect(clauseOn('treatment_notes', 'entry.collection')).toEqual({
        entry: { collection: TEXT_BERG },
      });
    });

    it('resolves a scope on the junction collection itself (junction view)', () => {
      expect(clauseOn('posts_treatment', 'item:service.name')).toEqual({
        'item:service': { name: TEXT_BERG },
      });
      expect(clauseOn('posts_treatment', 'item:service.translations.label:de-DE')).toEqual({
        'item:service': { translations: { label: TEXT_BERG } },
      });
    });

    it.each<[string, string, SearchSchemaOptions | undefined]>([
      ['a target outside one_allowed_collections', 'item:tags.name', undefined],
      ['an unreadable item field', 'item:service.name', { hiddenFields: ['posts_treatment.item'] }],
      ['a hidden polymorphic relation', 'item:service.name', { hidePolymorphicRelation: true }],
    ])('returns null on the junction view for %s', (_case, path, options) => {
      expect(clauseOn('posts_treatment', path, options)).toBeNull();
    });

    it('confirms the scope on the junction, not through the alias relation lookup', () => {
      const options = { asymmetricPolymorphicRelation: true };
      // Fixture rule (Directus core): the junction relation is appended only when it points back.
      const aliasRelations = (o?: SearchSchemaOptions) =>
        createSearchSchemaStores(o)
          .relationsStore.getRelationsForField('posts', 'treatment')
          .map((r) => r.field);
      expect(aliasRelations()).toEqual(['posts_id', 'item']);
      expect(aliasRelations(options)).toEqual(['posts_id']);

      expect(clause('treatment.item:service.name', options)).toEqual({
        treatment: { _some: { 'item:service': { name: TEXT_BERG } } },
      });
      expect(clause('treatment.collection', options)).toEqual({
        treatment: { _some: { collection: TEXT_BERG } },
      });
    });

    it('returns null for a scope when the junction item field is not readable', () => {
      const options = { hiddenFields: ['posts_treatment.item'] };
      expect(clause('treatment.item:service.name', options)).toBeNull();
      expect(clause('treatment.collection', options)).toEqual({
        treatment: { _some: { collection: TEXT_BERG } },
      });
    });

    it('returns null for a scope when the polymorphic relation is hidden', () => {
      const options = { hidePolymorphicRelation: true };
      expect(clause('treatment.item:service.name', options)).toBeNull();
      expect(clause('treatment.collection', options)).toEqual({
        treatment: { _some: { collection: TEXT_BERG } },
      });
    });
  });

  describe('unprovable paths', () => {
    it('returns null for a colon in a non-M2A segment', () => {
      expect(clause('user_created:x.email')).toBeNull();
    });

    it('returns null for a files hop', () => {
      expect(clause('gallery.directus_files_id.title')).toBeNull();
    });

    it('returns null for a scalar mid-path segment', () => {
      expect(clause('title.foo')).toBeNull();
    });

    it('returns null for an unknown root', () => {
      expect(clause('nope.email')).toBeNull();
    });

    it('returns null for a path without a sub-field', () => {
      expect(clause('title')).toBeNull();
    });
  });

  describe('restricted role', () => {
    it('returns null when the leaf is not readable', () => {
      expect(clause('user_created.email', { hiddenFields: ['directus_users.email'] })).toBeNull();
    });

    it('returns null when the root is not readable', () => {
      expect(clause('user_created.email', { hiddenFields: ['posts.user_created'] })).toBeNull();
    });
  });

  describe('store failures', () => {
    it.each(['fields', 'relations'] as const)('returns null when the %s store throws', (store) => {
      expect(() => clause('user_created.email', { throwOn: store })).not.toThrow();
      expect(clause('user_created.email', { throwOn: store })).toBeNull();
      expect(clause('treatment.item:service.name', { throwOn: store })).toBeNull();
    });
  });
});

describe('isPolymorphicItemField', () => {
  const { relationsStore } = createSearchSchemaStores();

  it('is true for the junction item field that owns the polymorphic relation', () => {
    expect(isPolymorphicItemField('posts_treatment', 'item', relationsStore)).toBe(true);
  });

  it.each([
    ['posts_treatment', 'collection'],
    ['posts_treatment', 'posts_id'],
    ['posts', 'title'],
  ])('is false for %s.%s', (collection, field) => {
    expect(isPolymorphicItemField(collection, field, relationsStore)).toBe(false);
  });

  it('is false when the relations store throws', () => {
    const throwing = createSearchSchemaStores({ throwOn: 'relations' }).relationsStore;
    expect(() => isPolymorphicItemField('posts_treatment', 'item', throwing)).not.toThrow();
    expect(isPolymorphicItemField('posts_treatment', 'item', throwing)).toBe(false);
  });
});
