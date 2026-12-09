import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  makeCanRead,
  makeSchemaStores,
  READ_ALL,
  type SchemaVariant,
} from '../../fixtures/manyToOneSchema';

// adjustFieldsForDisplays caches the SDK stores at module level; every test
// re-imports the composable against freshly mocked stores.
beforeEach(() => {
  vi.resetModules();
});

async function setup(variant?: SchemaVariant) {
  const stores = makeSchemaStores(variant);
  vi.doMock('@directus/extensions-sdk', () => ({
    useStores: () => ({
      useFieldsStore: () => stores.fieldsStore,
      useRelationsStore: () => stores.relationsStore,
    }),
    useCollection: () => ({ primaryKeyField: { value: { field: 'id' } } }),
  }));
  const { useAliasFields } = await import('@/composables/useAliasFields');
  const planning = { ...stores, canRead: makeCanRead(READ_ALL) };
  return { useAliasFields, planning };
}

function requestFields(aliasedFields: Record<string, { fields: string[]; key: string }>) {
  return [...new Set(Object.values(aliasedFields).flatMap((a) => a.fields || [a.key]))];
}

describe('useAliasFields — issue #63 column planning', () => {
  it("unplanned columns produce exactly today's fields and no alias", async () => {
    const { useAliasFields, planning } = await setup();
    const columns = [
      'project.owner',
      'project.user_updated',
      'translations',
      'translations.title',
      'blocks',
      'tags',
      'cover',
      'owner',
      'topic_rv',
      'title',
    ];
    const overrides = { owner: { template: '{{email}}' } };

    const today = useAliasFields(columns, 'notes', overrides);
    const planned = useAliasFields(columns, 'notes', overrides, planning);

    expect(planned.aliasedFields.value).toEqual(today.aliasedFields.value);
    expect(requestFields(planned.aliasedFields.value)).toEqual(
      requestFields(today.aliasedFields.value)
    );
    // Guard against a vacuous comparison: today's projection really expands.
    expect(requestFields(today.aliasedFields.value)).toEqual(
      expect.arrayContaining(['owner.email', 'topic_rv.name', 'cover.id'])
    );
    expect(today.aliasQuery.value).toEqual({});
    expect(planned.aliasQuery.value).toEqual({});
    expect(planned.relationalAlias.value).toEqual({});
    expect(planned.relationalPlans.value).toEqual({});
  });

  it('planned columns replace their projection and add the FK alias', async () => {
    const { useAliasFields, planning } = await setup();
    const result = useAliasFields(
      ['title', 'user_updated', 'user_updated.first_name'],
      'notes',
      {},
      planning
    );

    expect(result.aliasedFields.value.user_updated?.fields).toEqual([
      'user_updated.id',
      'user_updated.first_name',
      'user_updated.last_name',
      'user_updated.email',
    ]);
    expect(result.aliasedFields.value['user_updated.first_name']?.fields).toEqual([
      'user_updated.first_name',
    ]);
    expect(result.aliasedFields.value.title?.fields).toEqual(['title']);
    expect(result.aliasQuery.value).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.relationalAlias.value).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.relationalPlans.value.user_updated?.mode).toBe('label-user');
    // Existing public API unchanged: canonical lookup, no aliased display keys.
    expect(result.aliasedKeys.value).toEqual([]);
    const item = { user_updated: { first_name: 'Ada' }, slt_fk_user_updated: 'u1' };
    expect(result.getFromAliasedItem(item, 'user_updated.first_name')).toBe('Ada');
  });

  it("readable or unverifiable to-many siblings under a planned root keep today's projection", async () => {
    const { useAliasFields, planning } = await setup();
    const siblings = [
      'topic.translations.title',
      'topic.tags.tags_id.name',
      'topic.gallery.directus_files_id.title',
      'topic.sections.item:categories.name',
    ];
    const today = useAliasFields(siblings, 'notes', {});
    const planned = useAliasFields(['topic', ...siblings], 'notes', {}, planning);

    expect(planned.relationalPlans.value.topic?.mode).toBe('label-heuristic');
    for (const sibling of siblings) {
      expect(planned.aliasedFields.value[sibling]?.fields).toEqual(
        today.aliasedFields.value[sibling]?.fields
      );
      expect(planned.aliasedFields.value[sibling]?.fields.length).toBeGreaterThan(0);
    }
  });

  it('override on an M2O whose relation is hidden → unplanned, only the bare FK requested', async () => {
    const { useAliasFields, planning } = await setup({
      withoutRelations: ['notes.owner', 'notes.user_updated'],
    });
    for (const template of ['Kontakt: {{value}}', '{{email}}']) {
      const overrides = { owner: { template }, user_updated: { template } };
      // Today's override expander emits an unvalidated target path for `owner`.
      const today = useAliasFields(['owner'], 'notes', overrides);
      expect(today.aliasedFields.value.owner?.fields).not.toEqual(['owner']);

      const result = useAliasFields(['owner', 'user_updated'], 'notes', overrides, planning);
      expect(result.aliasedFields.value.owner?.fields).toEqual(['owner']);
      expect(result.aliasedFields.value.user_updated?.fields).toEqual(['user_updated']);
      expect(requestFields(result.aliasedFields.value)).toEqual(['owner', 'user_updated']);
      expect(result.relationalPlans.value).toEqual({});
      expect(result.aliasQuery.value).toEqual({});
    }
  });

  it('override on an M2O whose relation is hidden → its X.<sub> sibling is not requested', async () => {
    const { useAliasFields, planning } = await setup({ withoutRelations: ['notes.owner'] });
    // The role reads the FK only: directus_users and the relation are hidden from it.
    const fkOnly = { ...planning, canRead: makeCanRead({ notes: ['id', 'owner'] }) };
    for (const template of ['Kontakt: {{value}}', '{{email}}']) {
      const overrides = { owner: { template } };
      // Today's projection of the sibling requests the hidden target path (whole list 403).
      const today = useAliasFields(['owner', 'owner.email'], 'notes', overrides);
      expect(requestFields(today.aliasedFields.value)).toContain('owner.email');

      for (const columns of [
        ['owner', 'owner.email'],
        ['owner.email', 'owner'],
      ]) {
        const result = useAliasFields(columns, 'notes', overrides, fkOnly);
        expect(requestFields(result.aliasedFields.value)).toEqual(['owner']);
        expect(result.aliasedFields.value['owner.email']?.fields).toEqual([]);
        expect(result.relationalPlans.value).toEqual({});
        expect(result.aliasQuery.value).toEqual({});
      }
    }
  });

  it('without planning dependencies nothing is planned', async () => {
    const { useAliasFields } = await setup();
    const result = useAliasFields(['user_updated'], 'notes', {});
    expect(result.aliasedFields.value.user_updated?.fields).toEqual(['user_updated']);
    expect(result.aliasQuery.value).toEqual({});
    expect(result.relationalPlans.value).toEqual({});
    expect(result.relationalAlias.value).toEqual({});
  });
});
