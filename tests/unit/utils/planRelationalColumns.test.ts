import { describe, it, expect } from 'vitest';
import {
  appendAliasKeys,
  classifyPath,
  isPathReadable,
  planRelationalColumns,
  type PathGate,
  type RelationalColumnPlan,
} from '@/utils/planRelationalColumns';
import { createDescribeHop } from '@/utils/describeHop';
import { resolveRelationalCell } from '@/utils/relationLabel';
import {
  makeCanRead,
  makeSchemaStores,
  READ_ALL,
  type SchemaVariant,
} from '../../fixtures/manyToOneSchema';

type Overrides = Record<string, { template: string; display?: string }>;

interface PlanOptions {
  overrides?: Overrides;
  readable?: Record<string, readonly string[]>;
  variant?: SchemaVariant;
  baseFields?: (column: string) => string[];
}

function plan(columns: string[], options: PlanOptions = {}) {
  const { fieldsStore, relationsStore } = makeSchemaStores(options.variant);
  return planRelationalColumns({
    collection: 'notes',
    columns,
    overrides: options.overrides ?? {},
    fieldsStore,
    relationsStore,
    describeHop: createDescribeHop(fieldsStore, relationsStore),
    canRead: makeCanRead(options.readable ?? READ_ALL),
    baseFields: options.baseFields,
  });
}

function gate(options: PlanOptions = {}): PathGate {
  const { fieldsStore, relationsStore } = makeSchemaStores(options.variant);
  return {
    fieldsStore,
    relationsStore,
    describeHop: createDescribeHop(fieldsStore, relationsStore),
    canRead: makeCanRead(options.readable ?? READ_ALL),
  };
}

function readable(collection: string, path: string, options: PlanOptions = {}): boolean {
  return isPathReadable(collection, path, gate(options));
}

function classify(collection: string, path: string, options: PlanOptions = {}) {
  return classifyPath(collection, path, gate(options));
}

const USER_LABEL_PLAN: RelationalColumnPlan = {
  mode: 'label-user',
  targetCollection: 'directus_users',
  targetPk: 'id',
  fkAlias: 'slt_fk_user_updated',
  valuePath: 'user_updated',
  displayOptions: {},
  template: null,
};

const OWNER_DISPLAY_PLAN: RelationalColumnPlan = {
  mode: 'display-user',
  targetCollection: 'directus_users',
  targetPk: 'id',
  fkAlias: 'slt_fk_owner',
  valuePath: 'owner',
  displayOptions: { display: 'avatar', circle: true },
  template: null,
};

const CATEGORY_SCALAR_PLAN: RelationalColumnPlan = {
  mode: 'display-scalar',
  targetCollection: 'categories',
  targetPk: 'id',
  fkAlias: 'slt_fk_category',
  valuePath: 'category',
  displayOptions: { bold: true },
  template: null,
};

const OWNER_DISPLAY_FIELDS = [
  'owner.id',
  'owner.email',
  'owner.first_name',
  'owner.last_name',
  'owner.avatar.id',
  'owner.avatar.modified_on',
];

describe('isPathReadable', () => {
  it('accepts a readable path across an m2o and a file hop', () => {
    expect(readable('notes', 'owner.email')).toBe(true);
    expect(readable('notes', 'owner.avatar.id')).toBe(true);
    expect(readable('notes', 'title')).toBe(true);
  });

  it('rejects an unreadable leaf', () => {
    const r = { ...READ_ALL, directus_users: ['id', 'first_name', 'last_name', 'avatar'] };
    expect(readable('notes', 'owner.email', { readable: r })).toBe(false);
    expect(readable('notes', 'owner.first_name', { readable: r })).toBe(true);
  });

  it('rejects an unreadable hop (root field or related field)', () => {
    expect(readable('notes', 'owner.email', { readable: { ...READ_ALL, notes: ['id'] } })).toBe(
      false
    );
    expect(
      readable('notes', 'owner.avatar.id', {
        readable: { ...READ_ALL, directus_users: ['id', 'email'] },
      })
    ).toBe(false);
    expect(
      readable('notes', 'owner.avatar.id', { readable: { ...READ_ALL, directus_files: [] } })
    ).toBe(false);
  });

  it('rejects a path whose relation is missing from the store', () => {
    expect(
      readable('notes', 'user_updated.email', {
        variant: { withoutRelations: ['notes.user_updated'] },
      })
    ).toBe(false);
  });

  it('rejects a non-relational hop and an empty path', () => {
    expect(readable('notes', 'title.length')).toBe(false);
    expect(readable('notes', '')).toBe(false);
  });

  it('rejects a field deleted from the schema even with a `*` grant', () => {
    expect(
      readable('notes', 'topic.private_note', {
        variant: { withoutFields: ['topics.private_note'] },
      })
    ).toBe(false);
  });

  it('rejects a special:file hop whose relation is not confirmed by the store', () => {
    expect(
      readable('notes', 'owner.avatar.id', {
        variant: { withoutRelations: ['directus_users.avatar'] },
      })
    ).toBe(false);
  });
});

describe('classifyPath', () => {
  it('verifies confirmed translations, M2M and O2M-side hops', () => {
    expect(classify('notes', 'topic.translations.title')).toBe('readable');
    expect(classify('notes', 'topic.tags.tags_id.name')).toBe('readable');
    expect(classify('notes', 'topic.comments.body')).toBe('readable');
    expect(
      classify('notes', 'topic.comments.body', { readable: { ...READ_ALL, comments: ['id'] } })
    ).toBe('unreadable');
  });

  it('unreadable: unreadable leaf behind a confirmed to-many hop', () => {
    expect(
      classify('notes', 'topic.translations.title', {
        readable: { ...READ_ALL, topics_translations: ['id', 'languages_code'] },
      })
    ).toBe('unreadable');
  });

  it('unverifiable: to-many relation hidden from the role store (e.g. back-FK unreadable)', () => {
    const hidden = (relation: string): PlanOptions => ({
      variant: { withoutRelations: [relation] },
    });
    expect(
      classify('notes', 'topic.translations.title', hidden('topics_translations.topics_id'))
    ).toBe('unverifiable');
    expect(classify('notes', 'topic.comments.body', hidden('comments.topic'))).toBe('unverifiable');
    expect(classify('notes', 'topic.tags.tags_id.name', hidden('topics_tags.topics_id'))).toBe(
      'unverifiable'
    );
  });

  it('unreadable: to-one relation missing from the role store', () => {
    const hidden = (relation: string): PlanOptions => ({
      variant: { withoutRelations: [relation] },
    });
    expect(classify('notes', 'topic.name', hidden('notes.topic'))).toBe('unreadable');
    expect(classify('notes', 'owner.avatar.id', hidden('directus_users.avatar'))).toBe(
      'unreadable'
    );
  });

  it('unverifiable: files junction and M2A hops end the walk', () => {
    expect(classify('notes', 'topic.gallery.directus_files_id.title')).toBe('unverifiable');
    expect(classify('notes', 'topic.sections.item:categories.name')).toBe('unverifiable');
  });

  it('an unreadable prefix wins over an unverifiable hop', () => {
    expect(
      classify('notes', 'topic.sections.item:categories.name', {
        readable: { ...READ_ALL, topics: ['id', 'name'] },
      })
    ).toBe('unreadable');
  });
});

describe('planRelationalColumns — planned columns', () => {
  it('audit user_updated alone → label-user with label fields and FK alias', () => {
    expect(plan(['user_updated'])).toEqual({
      fields: [
        'user_updated.id',
        'user_updated.first_name',
        'user_updated.last_name',
        'user_updated.email',
      ],
      fieldsByColumn: {
        user_updated: [
          'user_updated.id',
          'user_updated.first_name',
          'user_updated.last_name',
          'user_updated.email',
        ],
      },
      alias: { slt_fk_user_updated: 'user_updated' },
      plans: { user_updated: USER_LABEL_PLAN },
    });
  });

  it('user_updated with the user_updated.first_name sibling (root first) stays label-user', () => {
    const result = plan(['user_updated', 'user_updated.first_name']);
    expect(result.fields).toEqual([
      'user_updated.id',
      'user_updated.first_name',
      'user_updated.last_name',
      'user_updated.email',
    ]);
    expect(result.fieldsByColumn['user_updated.first_name']).toEqual(['user_updated.first_name']);
    expect(result.alias).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.plans).toEqual({ user_updated: USER_LABEL_PLAN });
  });

  it('user_updated with the user_updated.first_name sibling (sibling first) stays label-user', () => {
    const result = plan(['user_updated.first_name', 'user_updated']);
    expect(result.fields).toEqual([
      'user_updated.first_name',
      'user_updated.id',
      'user_updated.last_name',
      'user_updated.email',
    ]);
    expect(result.alias).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.plans).toEqual({ user_updated: USER_LABEL_PLAN });
  });

  it('owner with display `user` → display-user with the user display projection', () => {
    expect(plan(['owner'])).toEqual({
      fields: OWNER_DISPLAY_FIELDS,
      fieldsByColumn: { owner: OWNER_DISPLAY_FIELDS },
      alias: { slt_fk_owner: 'owner' },
      plans: { owner: OWNER_DISPLAY_PLAN },
    });
  });

  it('owner with display `user` and an owner.email sibling keeps display-user', () => {
    const result = plan(['owner', 'owner.email']);
    expect(result.fields).toEqual(OWNER_DISPLAY_FIELDS);
    expect(result.fieldsByColumn['owner.email']).toEqual(['owner.email']);
    expect(result.alias).toEqual({ slt_fk_owner: 'owner' });
    expect(result.plans).toEqual({ owner: OWNER_DISPLAY_PLAN });
  });

  it('category with explicit formatted-value alone → display-scalar, bare FK + alias', () => {
    expect(plan(['category'])).toEqual({
      fields: ['category'],
      fieldsByColumn: { category: ['category'] },
      alias: { slt_fk_category: 'category' },
      plans: { category: CATEGORY_SCALAR_PLAN },
    });
  });

  it('category formatted-value with the category.slug sibling, root first', () => {
    const result = plan(['category', 'category.slug']);
    expect(result.fields).toEqual(['category', 'category.slug']);
    expect(result.alias).toEqual({ slt_fk_category: 'category' });
    expect(result.plans).toEqual({ category: CATEGORY_SCALAR_PLAN });
  });

  it('category formatted-value with the category.slug sibling, sibling first', () => {
    const result = plan(['category.slug', 'category']);
    expect(result.fields).toEqual(['category.slug', 'category']);
    expect(result.alias).toEqual({ slt_fk_category: 'category' });
    expect(result.plans).toEqual({ category: CATEGORY_SCALAR_PLAN });
  });

  it('isPathReadable false for email → no owner.email requested', () => {
    const result = plan(['owner'], {
      readable: { ...READ_ALL, directus_users: ['id', 'first_name', 'last_name', 'avatar'] },
    });
    expect(result.fields).toEqual([
      'owner.id',
      'owner.first_name',
      'owner.last_name',
      'owner.avatar.id',
      'owner.avatar.modified_on',
    ]);
    expect(result.fields).not.toContain('owner.email');
    expect(result.plans.owner).toEqual(OWNER_DISPLAY_PLAN);
  });

  it('unreadable owner.email sibling is not requested', () => {
    const result = plan(['owner', 'owner.email'], {
      readable: { ...READ_ALL, directus_users: ['id', 'first_name', 'last_name', 'avatar'] },
    });
    expect(result.fields).not.toContain('owner.email');
    expect(result.fieldsByColumn['owner.email']).toEqual([]);
  });

  it('special:file avatar without a confirmed relation → no owner.avatar.* path', () => {
    const result = plan(['owner'], { variant: { withoutRelations: ['directus_users.avatar'] } });
    expect(result.fields).toEqual([
      'owner.id',
      'owner.email',
      'owner.first_name',
      'owner.last_name',
    ]);
    expect(result.plans.owner).toEqual(OWNER_DISPLAY_PLAN);
  });

  it('a real field named like the alias → the alias takes the next free name', () => {
    const result = plan(['owner'], { variant: { extraFields: ['notes.slt_fk_owner'] } });
    expect(result.alias).toEqual({ slt_fk_owner_2: 'owner' });
    expect(result.plans.owner?.fkAlias).toBe('slt_fk_owner_2');
  });

  it('alias de-duplication is deterministic and skips every taken name', () => {
    const result = plan(['owner'], {
      variant: { extraFields: ['notes.slt_fk_owner', 'notes.slt_fk_owner_2'] },
    });
    expect(result.alias).toEqual({ slt_fk_owner_3: 'owner' });
    expect(result.plans.owner?.fkAlias).toBe('slt_fk_owner_3');
  });

  it('relation missing for user_updated → fk-only, only user_updated + alias', () => {
    expect(
      plan(['user_updated'], { variant: { withoutRelations: ['notes.user_updated'] } })
    ).toEqual({
      fields: ['user_updated'],
      fieldsByColumn: { user_updated: ['user_updated'] },
      alias: { slt_fk_user_updated: 'user_updated' },
      plans: {
        user_updated: {
          mode: 'fk-only',
          targetCollection: null,
          targetPk: null,
          fkAlias: 'slt_fk_user_updated',
          valuePath: 'user_updated',
          displayOptions: {},
          template: null,
        },
      },
    });
  });

  it('target PK missing in the fields store → no X.<pk>, FK alias still present', () => {
    const result = plan(['user_updated'], { variant: { withoutPrimaryKey: ['directus_users'] } });
    expect(result.fields).toEqual([
      'user_updated.first_name',
      'user_updated.last_name',
      'user_updated.email',
    ]);
    expect(result.alias).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.plans.user_updated).toEqual({ ...USER_LABEL_PLAN, targetPk: null });
  });

  it('no readable target field → no target paths, FK alias carries the key', () => {
    const result = plan(['user_updated'], { readable: { ...READ_ALL, directus_users: [] } });
    expect(result.fields).toEqual([]);
    expect(result.alias).toEqual({ slt_fk_user_updated: 'user_updated' });
    expect(result.plans.user_updated?.mode).toBe('label-user');
  });

  it('unreadable FK field → no alias and no target paths', () => {
    const result = plan(['user_updated'], { readable: { ...READ_ALL, notes: ['id', 'title'] } });
    expect(result.fields).toEqual([]);
    expect(result.alias).toEqual({});
    expect(result.plans.user_updated).toEqual({ ...USER_LABEL_PLAN, fkAlias: null });
  });

  it('topic without display → label-heuristic carrying the #48 template; cell text "News"', () => {
    const result = plan(['topic']);
    expect(result.fields).toEqual(['topic.name', 'topic.id']);
    expect(result.alias).toEqual({ slt_fk_topic: 'topic' });
    const topicPlan = result.plans.topic!;
    expect(topicPlan).toEqual({
      mode: 'label-heuristic',
      targetCollection: 'topics',
      targetPk: 'id',
      fkAlias: 'slt_fk_topic',
      valuePath: 'topic',
      displayOptions: {},
      template: '{{name}}',
    });
    expect(
      resolveRelationalCell({
        mode: topicPlan.mode,
        related: { name: 'News', id: 5 },
        fk: 5,
        targetPk: topicPlan.targetPk,
        template: topicPlan.template ?? undefined,
      })
    ).toEqual({ kind: 'text', text: 'News' });
  });

  it('topic + topic.private_note with private_note unreadable → sibling not requested', () => {
    const result = plan(['topic', 'topic.private_note'], {
      readable: { ...READ_ALL, topics: ['id', 'name'] },
    });
    expect(result.fields).toEqual(['topic.name', 'topic.id']);
    expect(result.fields).not.toContain('topic.private_note');
    expect(result.plans.topic?.mode).toBe('label-heuristic');
  });

  it('label-heuristic without a heuristic label field → template null, only the target PK', () => {
    const result = plan(['batch']);
    expect(result.fields).toEqual(['batch.id']);
    expect(result.alias).toEqual({ slt_fk_batch: 'batch' });
    expect(result.plans.batch).toMatchObject({
      mode: 'label-heuristic',
      targetCollection: 'batches',
      targetPk: 'id',
      template: null,
    });
  });

  it('deleted sibling field with a `*` grant → not requested', () => {
    const result = plan(['topic', 'topic.private_note'], {
      variant: { withoutFields: ['topics.private_note'] },
    });
    expect(result.fields).toEqual(['topic.name', 'topic.id']);
    expect(result.fieldsByColumn['topic.private_note']).toEqual([]);
  });

  it('readable topic.translations.title sibling is kept', () => {
    const result = plan(['topic', 'topic.translations.title']);
    expect(result.fields).toEqual(['topic.name', 'topic.id', 'topic.translations.title']);
    expect(result.plans.topic?.mode).toBe('label-heuristic');
  });

  it('topic.translations.title sibling with an unreadable leaf is dropped', () => {
    const result = plan(['topic', 'topic.translations.title'], {
      readable: { ...READ_ALL, topics_translations: ['id', 'languages_code'] },
    });
    expect(result.fields).toEqual(['topic.name', 'topic.id']);
    expect(result.fieldsByColumn['topic.translations.title']).toEqual([]);
  });

  it('topic.translations.title sibling whose translations relation is hidden from the role store is kept', () => {
    const result = plan(['topic', 'topic.translations.title'], {
      variant: { withoutRelations: ['topics_translations.topics_id'] },
    });
    expect(result.plans.topic?.mode).toBe('label-heuristic');
    expect(result.fieldsByColumn['topic.translations.title']).toEqual(['topic.translations.title']);
    expect(result.fields).toEqual(['topic.name', 'topic.id', 'topic.translations.title']);
  });

  it('M2M sibling through the junction is kept', () => {
    const result = plan(['topic.tags.tags_id.name', 'topic']);
    expect(result.fields).toEqual(['topic.tags.tags_id.name', 'topic.name', 'topic.id']);
  });

  it('files-junction and M2A siblings (unverifiable) are kept exactly as today', () => {
    const result = plan([
      'topic',
      'topic.gallery.directus_files_id.title',
      'topic.sections.item:categories.name',
    ]);
    expect(result.fieldsByColumn['topic.gallery.directus_files_id.title']).toEqual([
      'topic.gallery.directus_files_id.title',
    ]);
    expect(result.fieldsByColumn['topic.sections.item:categories.name']).toEqual([
      'topic.sections.item:categories.name',
    ]);
  });

  it('writable FK without a relational special but with an owned relation is planned', () => {
    const result = plan(['legacy_owner']);
    expect(result.fields).toEqual(['legacy_owner.name', 'legacy_owner.id']);
    expect(result.alias).toEqual({ slt_fk_legacy_owner: 'legacy_owner' });
    expect(result.plans.legacy_owner).toMatchObject({
      mode: 'label-heuristic',
      targetCollection: 'people',
      template: '{{name}}',
    });
  });

  it('alias values never contain a period', () => {
    const result = plan(['user_updated', 'owner', 'category', 'topic', 'user_updated.email']);
    for (const value of Object.values(result.alias)) expect(value).not.toContain('.');
  });
});

describe("planRelationalColumns — unplanned columns keep today's projection", () => {
  // Stand-in for today's per-column projection (adjustFieldsForDisplays).
  const TODAY: Record<string, string[]> = {
    'project.owner': ['project.owner'],
    'project.user_updated': ['project.user_updated'],
    translations: ['translations'],
    'translations.title': ['translations.title'],
    blocks: ['blocks.collection'],
    tags: ['tags.tags_id.name'],
    cover: ['cover.id', 'cover.type', 'cover.title', 'cover.filename_download'],
    owner: ['owner.email'],
    topic_rv: ['topic_rv.name', 'topic_rv.id'],
    title: ['title'],
  };
  const baseFields = (column: string) => TODAY[column] ?? [column];

  it('project.owner, project.user_updated, translations, M2A, M2M, file, override template, related-values → not planned', () => {
    const columns = Object.keys(TODAY);
    const result = plan(columns, {
      overrides: { owner: { template: '{{email}}' } },
      baseFields,
    });
    expect(result.plans).toEqual({});
    expect(result.alias).toEqual({});
    expect(result.fields).toEqual(columns.flatMap(baseFields));
    expect(result.fieldsByColumn).toEqual(TODAY);
  });

  it('override template + relation hidden from the role → unplanned, only the bare FK requested', () => {
    // Stand-in for the legacy override expander, which emits unvalidated target
    // paths when the relation is missing (e.g. `owner.value`).
    const legacyExpansion = (column: string) => [`${column}.value`, `${column}.email`];
    for (const template of ['Kontakt: {{value}}', '{{email}}']) {
      const result = plan(['owner'], {
        baseFields: legacyExpansion,
        overrides: { owner: { template } },
        variant: { withoutRelations: ['notes.owner'] },
      });
      expect(result.plans).toEqual({});
      expect(result.alias).toEqual({});
      expect(result.fields).toEqual(['owner']);
    }
  });

  it('the same owner column is planned without and unplanned with an override {{email}}', () => {
    const withoutOverride = plan(['owner'], { baseFields });
    expect(withoutOverride.plans.owner?.mode).toBe('display-user');
    expect(withoutOverride.fields).toEqual(OWNER_DISPLAY_FIELDS);

    const withOverride = plan(['owner'], {
      baseFields,
      overrides: { owner: { template: '{{email}}' } },
    });
    expect(withOverride.plans).toEqual({});
    expect(withOverride.alias).toEqual({});
    expect(withOverride.fields).toEqual(['owner.email']);
  });

  it('defaults the projection of an unplanned column to the column itself', () => {
    const result = plan(['title', 'project.owner']);
    expect(result.fields).toEqual(['title', 'project.owner']);
    expect(result.plans).toEqual({});
  });
});

describe('appendAliasKeys', () => {
  it('appends alias keys after the sanitized fields, once', () => {
    expect(
      appendAliasKeys(['id', 'owner.email'], { slt_fk_owner: 'owner', slt_fk_topic: 'topic' })
    ).toEqual(['id', 'owner.email', 'slt_fk_owner', 'slt_fk_topic']);
    expect(appendAliasKeys(['id', 'slt_fk_owner'], { slt_fk_owner: 'owner' })).toEqual([
      'id',
      'slt_fk_owner',
    ]);
    expect(appendAliasKeys(['id'], {})).toEqual(['id']);
  });
});
