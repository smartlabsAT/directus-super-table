import { describe, it, expect } from 'vitest';
import {
  USER_LABEL_FIELDS,
  USER_DISPLAY_BASE_FIELDS,
  FK_ALIAS_PREFIX,
  SCALAR_DISPLAYS,
  EMPTY_CELL,
  ownedManyToOneTarget,
  hasManyToOneSpecial,
  primaryKeyOf,
  userDisplayPaths,
} from '@/utils/relationPrimitives';

type F = { field: string; meta?: { special?: string[] }; schema?: { is_primary_key?: boolean } };

function makeStores(
  fields: Record<string, F[]>,
  relations: Array<{ collection: string; field: string; related_collection: string | null }>
) {
  const fieldsStore = {
    getField: (c: string, f: string) => fields[c]?.find((x) => x.field === f) ?? null,
    getFieldsForCollection: (c: string) => fields[c] ?? [],
  };
  const relationsStore = {
    getRelationsForField: (c: string, f: string) =>
      relations.filter(
        (r) => (r.collection === c && r.field === f) || (r.related_collection === c)
      ),
  };
  return { fieldsStore, relationsStore };
}

describe('constants', () => {
  it('exposes the literal values', () => {
    expect(USER_LABEL_FIELDS).toEqual(['first_name', 'last_name', 'email']);
    expect(USER_DISPLAY_BASE_FIELDS).toEqual(['email', 'first_name', 'last_name']);
    expect(FK_ALIAS_PREFIX).toBe('slt_fk_');
    expect(SCALAR_DISPLAYS).toEqual(['formatted-value', 'raw']);
    expect(EMPTY_CELL).toBe('—');
  });
});

describe('ownedManyToOneTarget', () => {
  const fields = {
    articles: [
      { field: 'user_updated', meta: { special: ['user-updated'] } },
      { field: 'cover', meta: { special: ['file'] } },
      { field: 'tags', meta: { special: ['o2m'] } },
      { field: 'translations', meta: { special: ['translations'] } },
      { field: 'category', meta: { special: [] } },
      { field: 'title', meta: { special: [] } },
    ],
  };
  const relations = [
    { collection: 'articles', field: 'user_updated', related_collection: 'directus_users' },
    { collection: 'articles', field: 'cover', related_collection: 'directus_files' },
    { collection: 'tags', field: 'article', related_collection: 'articles' },
    { collection: 'articles', field: 'category', related_collection: 'categories' },
  ];
  const { fieldsStore, relationsStore } = makeStores(fields, relations);

  it('audit user field resolves to directus_users', () => {
    expect(ownedManyToOneTarget('articles', 'user_updated', relationsStore, fieldsStore)).toBe(
      'directus_users'
    );
  });
  it('M2O without m2o special resolves via relation', () => {
    expect(ownedManyToOneTarget('articles', 'category', relationsStore, fieldsStore)).toBe(
      'categories'
    );
  });
  it('excludes file, o2m, translations', () => {
    expect(ownedManyToOneTarget('articles', 'cover', relationsStore, fieldsStore)).toBeNull();
    expect(ownedManyToOneTarget('articles', 'tags', relationsStore, fieldsStore)).toBeNull();
    expect(
      ownedManyToOneTarget('articles', 'translations', relationsStore, fieldsStore)
    ).toBeNull();
  });
  it('null for plain field', () => {
    expect(ownedManyToOneTarget('articles', 'title', relationsStore, fieldsStore)).toBeNull();
  });
});

describe('hasManyToOneSpecial', () => {
  it('detects m2o, user-created, user-updated', () => {
    expect(hasManyToOneSpecial({ meta: { special: ['m2o'] } })).toBe(true);
    expect(hasManyToOneSpecial({ meta: { special: ['user-created'] } })).toBe(true);
    expect(hasManyToOneSpecial({ meta: { special: ['user-updated'] } })).toBe(true);
    expect(hasManyToOneSpecial({ meta: { special: ['file'] } })).toBe(false);
    expect(hasManyToOneSpecial(null)).toBe(false);
  });
});

describe('primaryKeyOf', () => {
  const { fieldsStore } = makeStores(
    {
      pages: [
        { field: 'title' },
        { field: 'slug', schema: { is_primary_key: true } },
      ],
      nopk: [{ field: 'a' }],
    },
    []
  );
  it('returns the PK field', () => expect(primaryKeyOf('pages', fieldsStore)).toBe('slug'));
  it('null when none', () => expect(primaryKeyOf('nopk', fieldsStore)).toBeNull());
});

describe('userDisplayPaths', () => {
  it('base paths only without avatar', () => {
    const { fieldsStore } = makeStores({ directus_users: [{ field: 'id' }] }, []);
    expect(userDisplayPaths(fieldsStore, 'id')).toEqual(['id', 'email', 'first_name', 'last_name']);
  });
  it('adds avatar paths when present', () => {
    const { fieldsStore } = makeStores(
      {
        directus_users: [{ field: 'id' }, { field: 'avatar' }],
        directus_files: [
          { field: 'id', schema: { is_primary_key: true } },
          { field: 'modified_on' },
        ],
      },
      []
    );
    expect(userDisplayPaths(fieldsStore, 'id')).toEqual([
      'id',
      'email',
      'first_name',
      'last_name',
      'avatar.id',
      'avatar.modified_on',
    ]);
  });
  it('omits avatar.<pk> when files PK missing from store', () => {
    const { fieldsStore } = makeStores(
      { directus_users: [{ field: 'avatar' }], directus_files: [{ field: 'modified_on' }] },
      []
    );
    expect(userDisplayPaths(fieldsStore, 'id')).toEqual([
      'id',
      'email',
      'first_name',
      'last_name',
      'avatar.modified_on',
    ]);
  });
  it('omits the PK path when the user PK is unknown', () => {
    const { fieldsStore } = makeStores({ directus_users: [{ field: 'id' }] }, []);
    expect(userDisplayPaths(fieldsStore, null)).toEqual(['email', 'first_name', 'last_name']);
  });
});
