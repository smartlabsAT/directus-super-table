import { describe, it, expect } from 'vitest';
import type { Field } from '@directus/types';
import {
  canEditRelationalTarget,
  isDrawerEditableField,
  isMainItemView,
  isRelationalEditingView,
  isUsablePrimaryKey,
  type DrawerFieldCheck,
} from '@/utils/relationalDrawer';

function fieldOf(
  field: string,
  meta: Record<string, unknown> = {},
  extra: Record<string, unknown> = {}
): Field {
  return { field, collection: 'articles', type: 'integer', meta, schema: null, ...extra } as Field;
}

function check(
  overrides: Partial<DrawerFieldCheck> & { field?: Field | null } = {}
): DrawerFieldCheck {
  const field = overrides.field === undefined ? fieldOf('author_id') : overrides.field;
  const fieldKey = overrides.fieldKey ?? field?.field ?? 'author_id';
  return {
    collection: 'articles',
    fieldKey,
    field,
    collectionFields: field ? [field] : [],
    relations: [{ collection: 'articles', field: fieldKey }],
    canRead: () => true,
    canUpdate: () => true,
    ...overrides,
  };
}

describe('isDrawerEditableField', () => {
  it('accepts an m2m alias', () => {
    const f = fieldOf('tags', { special: ['m2m'], interface: 'list-m2m' }, { type: 'alias' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(true);
  });

  it('rejects a hidden relational field (the form would show no field)', () => {
    const f = fieldOf(
      'tags',
      { special: ['m2m'], interface: 'list-m2m', hidden: true },
      { type: 'alias' }
    );
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('accepts an o2m alias', () => {
    const f = fieldOf('children', { special: ['o2m'] }, { type: 'alias' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(true);
  });

  it('accepts an m2a parent alias with the real relation pair', () => {
    const f = fieldOf('blocks', { special: ['m2a'] }, { type: 'alias' });
    const relations = [
      {
        collection: 'articles_blocks',
        field: 'articles_id',
        related_collection: 'articles',
        meta: { one_field: 'blocks', junction_field: 'item' },
      },
      {
        collection: 'articles_blocks',
        field: 'item',
        related_collection: null,
        meta: {
          one_collection_field: 'collection',
          one_allowed_collections: ['headings'],
          junction_field: 'articles_id',
        },
      },
    ];
    expect(isDrawerEditableField(check({ field: f, relations }))).toBe(true);
  });

  it('accepts files and single file fields', () => {
    const files = fieldOf('attachments', { special: ['files'] }, { type: 'alias' });
    const file = fieldOf('doc', { interface: 'file', special: ['file'] }, { type: 'uuid' });
    expect(isDrawerEditableField(check({ field: files }))).toBe(true);
    expect(isDrawerEditableField(check({ field: file }))).toBe(true);
  });

  it('accepts a foreign key with select-dropdown-m2o and no special', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(true);
  });

  it('accepts a foreign key with special m2o and a plain input interface', () => {
    const f = fieldOf('author_id', { interface: 'input', special: ['m2o'] });
    expect(isDrawerEditableField(check({ field: f }))).toBe(true);
  });

  it('rejects a foreign key without special and a plain input interface (inline keeps precedence)', () => {
    const f = fieldOf('author_id', { interface: 'input' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('rejects a dotted key when everything else is eligible', () => {
    const f = fieldOf('author.name', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('rejects a :lang suffixed key when everything else is eligible', () => {
    const f = fieldOf('author_id:de-DE', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('rejects a field without relations', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f, relations: [] }))).toBe(false);
  });

  it('rejects translations even with a relational special', () => {
    const f = fieldOf('translations', { special: ['translations', 'm2o'] }, { type: 'alias' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it.each(['file-image', 'image'])('rejects the %s interface even with special m2o', (iface) => {
    const f = fieldOf('cover', { interface: iface, special: ['m2o'] });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('rejects the polymorphic junction item field', () => {
    const item = fieldOf(
      'item',
      { interface: 'select-dropdown-m2o' },
      { collection: 'articles_blocks' }
    );
    const relations = [
      {
        collection: 'articles_blocks',
        field: 'item',
        meta: { one_collection_field: 'collection' },
      },
    ];
    expect(
      isDrawerEditableField(check({ field: item, collection: 'articles_blocks', relations }))
    ).toBe(false);
  });

  it('accepts a normal m2o named item without a discriminator', () => {
    const item = fieldOf(
      'item',
      { interface: 'select-dropdown-m2o' },
      { collection: 'articles_blocks' }
    );
    const relations = [
      { collection: 'articles_blocks', field: 'item', meta: { one_collection_field: null } },
    ];
    expect(
      isDrawerEditableField(check({ field: item, collection: 'articles_blocks', relations }))
    ).toBe(true);
  });

  it('rejects a polymorphic field with another name when it has a discriminator', () => {
    const target = fieldOf(
      'target',
      { interface: 'select-dropdown-m2o' },
      { collection: 'articles_blocks' }
    );
    const relations = [
      { collection: 'articles_blocks', field: 'target', meta: { one_collection_field: 'kind' } },
    ];
    expect(
      isDrawerEditableField(check({ field: target, collection: 'articles_blocks', relations }))
    ).toBe(false);
  });

  it.each(['api_token', 'user_created'])('rejects the guarded key %s', (key) => {
    const f = fieldOf(key, { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it.each(['user-created', 'user-updated', 'date-created', 'date-updated'])(
    'rejects audit special %s',
    (special) => {
      const f = fieldOf('owner_x', { special: [special, 'm2o'] });
      expect(isDrawerEditableField(check({ field: f }))).toBe(false);
    }
  );

  it('rejects readonly fields', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o', readonly: true });
    expect(isDrawerEditableField(check({ field: f }))).toBe(false);
  });

  it('rejects when read or update permission is missing', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f, canRead: () => false }))).toBe(false);
    expect(isDrawerEditableField(check({ field: f, canUpdate: () => false }))).toBe(false);
  });

  it('rejects a field missing from collectionFields', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f, collectionFields: [] }))).toBe(false);
  });

  it('rejects when only other fields are in collectionFields', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    expect(isDrawerEditableField(check({ field: f, collectionFields: [fieldOf('title')] }))).toBe(
      false
    );
  });

  it('rejects when the collectionFields entry is a group', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o' });
    const group = fieldOf('author_id', { special: ['group'] });
    expect(isDrawerEditableField(check({ field: f, collectionFields: [group] }))).toBe(false);
  });

  it('accepts a field that belongs to a group present in collectionFields', () => {
    const f = fieldOf('author_id', { interface: 'select-dropdown-m2o', group: 'meta_group' });
    const group = fieldOf('meta_group', { special: ['group'] });
    expect(isDrawerEditableField(check({ field: f, collectionFields: [group, f] }))).toBe(true);
  });
});

describe('isUsablePrimaryKey', () => {
  it.each([1, 'abc', '0'])('accepts %s', (v) => expect(isUsablePrimaryKey(v)).toBe(true));
  it.each([0, '', '+', null, undefined, {}])('rejects %s', (v) =>
    expect(isUsablePrimaryKey(v)).toBe(false)
  );
});

describe('isMainItemView', () => {
  it('is true when not versioned', () => expect(isMainItemView(false, 'draft')).toBe(true));
  it.each([undefined, null, '', 'published', 'main'])('is true for versioned %s', (q) =>
    expect(isMainItemView(true, q)).toBe(true)
  );
  it.each(['draft', 'my-version', ['draft']])('is false for versioned %s', (q) =>
    expect(isMainItemView(true, q)).toBe(false)
  );
});

describe('isRelationalEditingView', () => {
  const base = {
    editMode: true,
    readonly: false,
    primaryKeyField: 'id' as string | null | undefined,
    versioned: false,
    versionQuery: undefined as unknown,
  };

  it('is true for the base case', () => expect(isRelationalEditingView(base)).toBe(true));
  it.each([
    ['edit mode off', { editMode: false }],
    ['readonly', { readonly: true }],
    ['null primary key field', { primaryKeyField: null }],
    ['undefined primary key field', { primaryKeyField: undefined }],
    ['version view', { versioned: true, versionQuery: 'draft' }],
  ])('is false with %s', (_label, override) =>
    expect(isRelationalEditingView({ ...base, ...override })).toBe(false)
  );
});

describe('canEditRelationalTarget', () => {
  const context = {
    collection: 'articles',
    viewAllowed: true,
    isColumnEditable: (f: string) => f === 'tags',
  };
  const target = { collection: 'articles', primaryKey: 5 as unknown, field: 'tags' };

  it('is true for a matching target', () =>
    expect(canEditRelationalTarget(target, context)).toBe(true));
  it('is false for another collection', () =>
    expect(canEditRelationalTarget({ ...target, collection: 'pages' }, context)).toBe(false));
  it('is false when the view is not allowed', () =>
    expect(canEditRelationalTarget(target, { ...context, viewAllowed: false })).toBe(false));
  it('is false for an unusable primary key', () =>
    expect(canEditRelationalTarget({ ...target, primaryKey: 0 }, context)).toBe(false));
  it('is false for a non-editable column', () =>
    expect(canEditRelationalTarget({ ...target, field: 'title' }, context)).toBe(false));
});
