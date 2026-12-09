import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import type { RelationalColumnPlan } from '@/utils/planRelationalColumns';

/*
 * Issue #63: a top-level many-to-one column renders from its column plan
 * (`relationalPlan` + `foreignKey`); every column without a plan keeps today's
 * rendering. Field fixtures mirror what super-table passes as `header.field`:
 * the store field plus `display` defaulted from the type when `meta.display`
 * is null (getDefaultDisplayForType).
 */

const USERS = 'directus_users';

const fields: Record<string, Record<string, any>> = {
  // Audit user field without display → label-user.
  user_updated: {
    collection: 'articles',
    field: 'user_updated',
    type: 'uuid',
    display: 'formatted-value',
    meta: { special: ['user-updated'], display: null, readonly: true },
  },
  // M2O to users with an explicit `user` display (avatar only).
  assignee: {
    collection: 'articles',
    field: 'assignee',
    type: 'uuid',
    display: 'user',
    displayOptions: { display: 'avatar', circle: true },
    meta: {
      special: ['m2o'],
      display: 'user',
      display_options: { display: 'avatar', circle: true },
    },
  },
  // M2O with an explicit scalar display.
  category: {
    collection: 'articles',
    field: 'category',
    type: 'integer',
    display: 'formatted-value',
    displayOptions: { prefix: '#' },
    meta: { special: ['m2o'], display: 'formatted-value', display_options: { prefix: '#' } },
  },
  // M2O whose relation is hidden from the role → fk-only.
  reviewer: {
    collection: 'articles',
    field: 'reviewer',
    type: 'uuid',
    display: 'formatted-value',
    meta: { special: ['m2o'], display: null },
  },
  // M2O without display → #48 heuristic ({{name}}).
  topic: {
    collection: 'articles',
    field: 'topic',
    type: 'integer',
    display: 'formatted-value',
    meta: { special: ['m2o'], display: null },
  },
  // Writable integer FK (interface input, no relational special) that owns an M2O.
  owner: {
    collection: 'articles',
    field: 'owner',
    type: 'integer',
    interface: 'input',
    display: 'formatted-value',
    meta: { special: [], display: null, interface: 'input' },
  },
  published_on: {
    collection: 'articles',
    field: 'published_on',
    type: 'timestamp',
    interface: 'datetime',
    display: 'datetime',
    meta: { special: null, display: null, interface: 'datetime' },
  },
  cover: {
    collection: 'articles',
    field: 'cover',
    type: 'uuid',
    interface: 'file-image',
    display: 'image',
    meta: { special: ['file'], display: 'image', interface: 'file-image' },
  },
  blocks: {
    collection: 'articles',
    field: 'blocks',
    type: 'alias',
    display: 'raw',
    meta: { special: ['m2a'], display: null },
  },
};

// `project.owner` resolves to the owner field of `projects` (store getField on a path).
const projectOwnerField = {
  collection: 'projects',
  field: 'owner',
  type: 'uuid',
  display: 'formatted-value',
  meta: { special: ['m2o'], display: null },
};

const translationTitleField = {
  collection: 'articles_translations',
  field: 'translations.title',
  type: 'string',
  display: 'formatted-value',
  meta: { display: null },
};

const relations: Record<string, any[]> = {
  'articles.user_updated': [
    { collection: 'articles', field: 'user_updated', related_collection: USERS },
  ],
  'articles.assignee': [{ collection: 'articles', field: 'assignee', related_collection: USERS }],
  'articles.category': [
    { collection: 'articles', field: 'category', related_collection: 'categories' },
  ],
  'articles.topic': [{ collection: 'articles', field: 'topic', related_collection: 'topics' }],
  'articles.owner': [{ collection: 'articles', field: 'owner', related_collection: 'people' }],
  'articles.blocks': [
    {
      collection: 'articles_blocks',
      field: 'item',
      meta: { one_collection_field: 'collection', one_allowed_collections: ['headings'] },
    },
  ],
  'projects.owner': [{ collection: 'projects', field: 'owner', related_collection: USERS }],
};

vi.mock('@directus/extensions-sdk', () => ({
  useStores: () => ({
    useFieldsStore: () => ({
      getField: (c: string, f: string) => {
        if (c === 'articles') return fields[f] ?? null;
        if (c === 'projects' && f === 'owner') return projectOwnerField;
        if ((c === 'topics' || c === 'people') && f === 'name') return { collection: c, field: f };
        if (c === USERS) return { collection: c, field: f, meta: {} };
        return null;
      },
      getFieldsForCollection: () => [],
    }),
    useRelationsStore: () => ({
      getRelationsForField: (c: string, f: string) => relations[`${c}.${f}`] ?? [],
    }),
    useUserStore: () => ({ currentUser: { language: 'en-US' } }),
  }),
  useApi: () => ({ get: vi.fn() }),
  useCollection: () => ({ primaryKeyField: { value: { field: 'id' } } }),
}));

vi.mock('@/composables/usePermissions', () => ({
  usePermissions: () => ({ canRead: () => true, canReadField: () => true, canUpdate: () => true }),
}));

// Counts render-display mounts: a remount (not a patch) drops the state of
// stateful core displays such as the user popover's cached user.
let renderDisplayMounts = 0;

beforeEach(() => {
  vi.clearAllMocks();
  renderDisplayMounts = 0;
});

const RenderDisplayStub = {
  name: 'RenderDisplayStub',
  props: [
    'value',
    'display',
    'options',
    'interface',
    'interfaceOptions',
    'type',
    'collection',
    'field',
  ],
  template: '<span class="rd" :data-display="display" />',
  mounted() {
    renderDisplayMounts++;
  },
};

// The real popover needs the notifications store; the stub keeps the display
// slot (what the cell shows) and exposes the editor value as a prop.
const InlineEditPopoverStub = {
  name: 'InlineEditPopover',
  props: ['value', 'isEditable'],
  emits: ['update:value', 'save'],
  template: '<div class="pop"><slot name="display" :value="value" /></div>',
};

function plan(
  valuePath: string,
  mode: RelationalColumnPlan['mode'],
  overrides: Partial<RelationalColumnPlan> = {}
): RelationalColumnPlan {
  return {
    mode,
    targetCollection: USERS,
    targetPk: 'id',
    fkAlias: `slt_fk_${valuePath}`,
    valuePath,
    displayOptions: {},
    template: null,
    ...overrides,
  };
}

async function mountCell(props: Record<string, unknown>) {
  const { default: Cell } = await import('@/components/EditableCellRelational.vue');
  return mount(Cell, {
    props: { primaryKeyFieldName: 'id', ...props } as any,
    global: {
      stubs: {
        'render-display': RenderDisplayStub,
        'v-icon': true,
        InlineEditPopover: InlineEditPopoverStub,
        ImageCell: { name: 'ImageCell', template: '<div class="image-cell" />' },
      },
      directives: { tooltip: {} },
    },
  });
}

describe('EditableCellRelational — planned many-to-one columns (issue #63)', () => {
  it('label-user: shows the trimmed name of an audit user without display', async () => {
    const wrapper = await mountCell({
      item: {
        id: 1,
        user_updated: { id: 'u1', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@x.test' },
        slt_fk_user_updated: 'u1',
      },
      fieldKey: 'user_updated',
      field: fields.user_updated,
      relationalPlan: plan('user_updated', 'label-user'),
      foreignKey: 'u1',
    });
    expect(wrapper.text()).toContain('Ada Lovelace');
    expect(wrapper.text()).not.toContain('[object Object]');
    expect(wrapper.find('.rd').exists()).toBe(false);
  });

  it('label-user: falls back to the e-mail when the name is empty', async () => {
    const wrapper = await mountCell({
      item: { id: 1, user_updated: { id: 'u1', email: 'ada@x.test' }, slt_fk_user_updated: 'u1' },
      fieldKey: 'user_updated',
      field: fields.user_updated,
      relationalPlan: plan('user_updated', 'label-user'),
      foreignKey: 'u1',
    });
    expect(wrapper.text()).toContain('ada@x.test');
  });

  it('display-user: render-display gets the user object and the display options', async () => {
    const assignee = {
      id: 'u2',
      first_name: 'Ada',
      last_name: 'Lovelace',
      avatar: { id: 'f1', modified_on: '2026-12-01T10:00:00Z' },
    };
    const wrapper = await mountCell({
      item: { id: 1, assignee, slt_fk_assignee: 'u2' },
      fieldKey: 'assignee',
      field: fields.assignee,
      relationalPlan: plan('assignee', 'display-user', {
        displayOptions: { display: 'avatar', circle: true },
      }),
      foreignKey: 'u2',
    });
    const rd = wrapper.findComponent({ name: 'RenderDisplayStub' });
    expect(rd.exists()).toBe(true);
    expect(rd.props('display')).toBe('user');
    expect(rd.props('options')).toEqual({ display: 'avatar', circle: true });
    expect(rd.props('value')).toEqual(assignee);
  });

  it('display-user: renders inside a fixed-height wrapper so the avatar keeps the native size', async () => {
    // The core user display sizes its avatar to 100% of its parent's height (the
    // native table cell); without a definite height it grows to the image size.
    const wrapper = await mountCell({
      item: { id: 1, assignee: { id: 'u2', first_name: 'Ada' }, slt_fk_assignee: 'u2' },
      fieldKey: 'assignee',
      field: fields.assignee,
      relationalPlan: plan('assignee', 'display-user', {
        displayOptions: { display: 'avatar', circle: true },
      }),
      foreignKey: 'u2',
    });
    const box = wrapper.find('.plan-display');
    expect(box.exists()).toBe(true);
    expect(box.findComponent({ name: 'RenderDisplayStub' }).exists()).toBe(true);
  });

  it('display-scalar: the scalar display sits in a layout-transparent wrapper, not the sized one', async () => {
    const wrapper = await mountCell({
      item: { id: 1, category: 3, slt_fk_category: 3 },
      fieldKey: 'category',
      field: fields.category,
      relationalPlan: plan('category', 'display-scalar', { displayOptions: { prefix: '#' } }),
      foreignKey: 3,
    });
    expect(wrapper.find('.plan-display').exists()).toBe(false);
    // display: contents keeps the core display as the flex item of the cell, so a
    // long scalar value keeps its own ellipsis (the sized wrapper would clip it).
    const passthrough = wrapper.find('.plan-display-passthrough');
    expect(passthrough.exists()).toBe(true);
    expect(passthrough.findComponent({ name: 'RenderDisplayStub' }).exists()).toBe(true);
  });

  it('display-user: fills the user id from the FK when only the avatar was readable', async () => {
    const assignee = { avatar: { id: 'f1', modified_on: '2026-12-01T10:00:00Z' } };
    const wrapper = await mountCell({
      item: { id: 1, assignee, slt_fk_assignee: 'u2' },
      fieldKey: 'assignee',
      field: fields.assignee,
      relationalPlan: plan('assignee', 'display-user', {
        displayOptions: { display: 'avatar', circle: true },
      }),
      foreignKey: 'u2',
    });
    const rd = wrapper.findComponent({ name: 'RenderDisplayStub' });
    expect(rd.props('value')).toEqual({
      id: 'u2',
      avatar: { id: 'f1', modified_on: '2026-12-01T10:00:00Z' },
    });
    expect(rd.props('options')).toEqual({ display: 'avatar', circle: true });
    // Display-only copy: the item itself is not mutated.
    expect(assignee).not.toHaveProperty('id');
  });

  it('display-scalar: render-display gets the scalar FK although a sibling expanded the relation', async () => {
    const wrapper = await mountCell({
      item: { id: 1, category: { id: 3, slug: 'news' }, slt_fk_category: 3 },
      fieldKey: 'category',
      field: fields.category,
      relationalPlan: plan('category', 'display-scalar', {
        targetCollection: 'categories',
        displayOptions: { prefix: '#' },
      }),
      foreignKey: 3,
    });
    const rd = wrapper.findComponent({ name: 'RenderDisplayStub' });
    expect(rd.exists()).toBe(true);
    expect(rd.props('value')).toBe(3);
    expect(rd.props('display')).toBe('formatted-value');
    expect(rd.props('options')).toEqual({ prefix: '#' });
  });

  it('display-user: a different user on the same row remounts the user display', async () => {
    const assigneePlan = plan('assignee', 'display-user', {
      displayOptions: { display: 'avatar', circle: true },
    });
    const wrapper = await mountCell({
      item: { id: 1, assignee: { id: 'uA', first_name: 'Alice' }, slt_fk_assignee: 'uA' },
      fieldKey: 'assignee',
      field: fields.assignee,
      relationalPlan: assigneePlan,
      foreignKey: 'uA',
    });
    expect(renderDisplayMounts).toBe(1);

    // Reload with the same user (new object): no remount needed.
    await wrapper.setProps({
      item: { id: 1, assignee: { id: 'uA', first_name: 'Alice' }, slt_fk_assignee: 'uA' },
    });
    expect(renderDisplayMounts).toBe(1);

    // Same row PK, another user after an inline edit + reload: the core user
    // popover caches the loaded user, so the display must remount.
    await wrapper.setProps({
      item: { id: 1, assignee: { id: 'uB', first_name: 'Bob' }, slt_fk_assignee: 'uB' },
      foreignKey: 'uB',
    });
    expect(renderDisplayMounts).toBe(2);
    expect(wrapper.findComponent({ name: 'RenderDisplayStub' }).props('value')).toMatchObject({
      id: 'uB',
    });

    // Only the avatar readable: the id filled from the FK keys the display.
    await wrapper.setProps({
      item: { id: 1, assignee: { avatar: { id: 'f3' } }, slt_fk_assignee: 'uC' },
      foreignKey: 'uC',
    });
    expect(renderDisplayMounts).toBe(3);
    expect(wrapper.findComponent({ name: 'RenderDisplayStub' }).props('value')).toMatchObject({
      id: 'uC',
    });
  });

  it('display-scalar: a changed foreign key remounts the scalar display', async () => {
    const categoryPlan = plan('category', 'display-scalar', {
      targetCollection: 'categories',
      displayOptions: { prefix: '#' },
    });
    const wrapper = await mountCell({
      item: { id: 1, category: 3, slt_fk_category: 3 },
      fieldKey: 'category',
      field: fields.category,
      relationalPlan: categoryPlan,
      foreignKey: 3,
    });
    expect(renderDisplayMounts).toBe(1);

    await wrapper.setProps({ item: { id: 1, category: 4, slt_fk_category: 4 }, foreignKey: 4 });
    expect(renderDisplayMounts).toBe(2);
    expect(wrapper.findComponent({ name: 'RenderDisplayStub' }).props('value')).toBe(4);
  });

  it('fk-only: shows the foreign key as text', async () => {
    const wrapper = await mountCell({
      item: { id: 1, reviewer: 'u9', slt_fk_reviewer: 'u9' },
      fieldKey: 'reviewer',
      field: fields.reviewer,
      relationalPlan: plan('reviewer', 'fk-only', { targetCollection: null, targetPk: null }),
      foreignKey: 'u9',
    });
    expect(wrapper.text()).toContain('u9');
    expect(wrapper.find('.rd').exists()).toBe(false);
  });

  it('label-heuristic: an empty label field on the target row falls back to the key', async () => {
    const wrapper = await mountCell({
      item: { id: 1, topic: { id: 4, name: '' }, slt_fk_topic: 4 },
      fieldKey: 'topic',
      field: fields.topic,
      relationalPlan: plan('topic', 'label-heuristic', {
        targetCollection: 'topics',
        template: '{{name}}',
      }),
      foreignKey: 4,
    });
    expect(wrapper.text()).toBe('4');
    expect(wrapper.text()).not.toContain('{{');
  });

  it('label-heuristic: a foreign key 0 is a set key, never —', async () => {
    const wrapper = await mountCell({
      item: { id: 1, topic: { id: 0, name: null }, slt_fk_topic: 0 },
      fieldKey: 'topic',
      field: fields.topic,
      relationalPlan: plan('topic', 'label-heuristic', {
        targetCollection: 'topics',
        template: '{{name}}',
      }),
      foreignKey: 0,
    });
    expect(wrapper.text()).toBe('0');
  });

  it('a reload to null/undefined shows — and never the mount cache', async () => {
    const topicPlan = plan('topic', 'label-heuristic', {
      targetCollection: 'topics',
      template: '{{name}}',
    });
    const wrapper = await mountCell({
      item: { id: 1, topic: { id: 4, name: 'News' }, slt_fk_topic: 4 },
      fieldKey: 'topic',
      field: fields.topic,
      relationalPlan: topicPlan,
      foreignKey: 4,
      editMode: true,
    });
    expect(wrapper.text()).toBe('News');
    // A special m2o column stays display-only.
    expect(wrapper.findComponent({ name: 'InlineEditPopover' }).exists()).toBe(false);

    // Relation not returned at all (undefined) and the FK cleared.
    await wrapper.setProps({ item: { id: 1, slt_fk_topic: null }, foreignKey: null });
    expect(wrapper.text()).toBe('—');

    // Relation cleared explicitly.
    await wrapper.setProps({ item: { id: 1, topic: null, slt_fk_topic: null }, foreignKey: null });
    expect(wrapper.text()).toBe('—');
  });

  it('an editable planned FK keeps the InlineEditPopover with the FK as editor value', async () => {
    const wrapper = await mountCell({
      item: { id: 1, owner: { id: 7, name: 'Ada' }, slt_fk_owner: 7 },
      fieldKey: 'owner',
      field: fields.owner,
      relationalPlan: plan('owner', 'label-heuristic', {
        targetCollection: 'people',
        template: '{{name}}',
      }),
      foreignKey: 7,
      editMode: true,
    });
    const popover = wrapper.findComponent({ name: 'InlineEditPopover' });
    expect(popover.exists()).toBe(true);
    expect(popover.props('value')).toBe(7);
    expect(popover.props('isEditable')).toBe(true);
    expect(wrapper.text()).toBe('Ada');

    popover.vm.$emit('update:value', 8);
    expect(wrapper.emitted('update')).toEqual([[1, 'owner', 8]]);

    // While the edit is pending the loaded row is stale: show the new key.
    await wrapper.setProps({ edits: 8 });
    expect(wrapper.findComponent({ name: 'InlineEditPopover' }).props('value')).toBe(8);
    expect(wrapper.text()).toBe('8');
  });
});

describe('EditableCellRelational — columns without a plan stay unchanged (issue #63)', () => {
  it('a date field without display still renders through datetime', async () => {
    const wrapper = await mountCell({
      item: { id: 1, published_on: '2026-12-01T10:00:00' },
      fieldKey: 'published_on',
      field: fields.published_on,
    });
    const rd = wrapper.findComponent({ name: 'RenderDisplayStub' });
    expect(rd.props('display')).toBe('datetime');
    expect(rd.props('value')).toBe('2026-12-01T10:00:00');
  });

  it('a special file image keeps the image branch and inline selection', async () => {
    const wrapper = await mountCell({
      item: { id: 1, cover: 'file-1' },
      fieldKey: 'cover',
      field: fields.cover,
      editMode: true,
    });
    const popover = wrapper.findComponent({ name: 'InlineEditPopover' });
    expect(popover.exists()).toBe(true);
    expect(popover.props('value')).toBe('file-1');
    expect(wrapper.findComponent({ name: 'ImageCell' }).exists()).toBe(true);

    popover.vm.$emit('update:value', 'file-2');
    expect(wrapper.emitted('update')).toEqual([[1, 'cover', 'file-2']]);
  });

  it('the nested project.owner column keeps its relational text branch', async () => {
    const wrapper = await mountCell({
      item: { id: 1, project: { owner: { first_name: 'Ada', last_name: 'Lovelace' } } },
      fieldKey: 'project.owner',
      field: projectOwnerField,
    });
    expect(wrapper.find('.editable-cell.relational .template-display').exists()).toBe(true);
    expect(wrapper.find('.rd').exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'InlineEditPopover' }).exists()).toBe(false);
    expect(wrapper.text()).toBe('—');
  });

  it('a language column of translations keeps the translation value', async () => {
    const wrapper = await mountCell({
      item: {
        id: 1,
        translations: [
          { languages_code: 'de-DE', title: 'Hallo' },
          { languages_code: 'en-US', title: 'Hello' },
        ],
      },
      fieldKey: 'translations.title:de-DE',
      field: translationTitleField,
    });
    expect(wrapper.findComponent({ name: 'InlineEditPopover' }).props('value')).toBe('Hallo');
  });

  it('an M2A column keeps its segment rendering', async () => {
    const wrapper = await mountCell({
      item: { id: 1, blocks: [{ collection: 'headings', item: { id: 5 } }] },
      fieldKey: 'blocks',
      field: fields.blocks,
    });
    expect(wrapper.find('.editable-cell.relational').text()).toBe('headings');
  });
});
