import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import type { RelationalColumnPlan } from '@/utils/planRelationalColumns';

/*
 * Issue #61: a relational cell the table marks as drawer-editable
 * (`relationalEditable`) opens the native item drawer on a click in edit mode.
 * The click is taken in the capture phase, so inner displays (popover cell,
 * links) never act on it. Every other cell keeps today's DOM (no wrapper).
 * Fixtures mirror EditableCellRelational.m2o.test.ts: the store field plus
 * `display` defaulted from the type.
 */

const fields: Record<string, Record<string, any>> = {
  // Many-to-many alias, rendered through the #48 heuristic ({{name}} of `tags`).
  tags: {
    collection: 'articles',
    field: 'tags',
    type: 'alias',
    interface: 'list-m2m',
    display: 'raw',
    meta: { special: ['m2m'], interface: 'list-m2m', display: null },
  },
  // Single file (not an image): non-relational branch, inline-unsupported today.
  attachment: {
    collection: 'articles',
    field: 'attachment',
    type: 'uuid',
    interface: 'file',
    display: 'formatted-value',
    meta: { special: ['file'], interface: 'file', display: null },
  },
  // Many-to-one without display, planned with the #48 heuristic ({{name}}).
  topic: {
    collection: 'articles',
    field: 'topic',
    type: 'integer',
    display: 'formatted-value',
    meta: { special: ['m2o'], display: null },
  },
};

const relations: Record<string, any[]> = {
  'articles.tags': [
    {
      collection: 'articles_tags',
      field: 'articles_id',
      related_collection: 'articles',
      meta: { junction_field: 'tags_id', one_field: 'tags' },
    },
  ],
  'articles.attachment': [
    { collection: 'articles', field: 'attachment', related_collection: 'directus_files' },
  ],
  'articles.topic': [{ collection: 'articles', field: 'topic', related_collection: 'topics' }],
};

vi.mock('@directus/extensions-sdk', () => ({
  useStores: () => ({
    useFieldsStore: () => ({
      getField: (c: string, f: string) => {
        if (c === 'articles') return fields[f] ?? null;
        if (c === 'articles_tags' && f === 'tags_id') {
          return { collection: c, field: f, schema: { foreign_key_table: 'tags' } };
        }
        if ((c === 'tags' || c === 'topics') && f === 'name') return { collection: c, field: f };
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

/** Click handler of the stub popover's inner element (the real popover opens its menu here). */
const innerClick = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

// The real popover needs the notifications store; the stub keeps the display
// slot, records `editModeActive` and owns a clickable inner element.
const InlineEditPopoverStub = {
  name: 'InlineEditPopover',
  props: ['value', 'isEditable', 'editModeActive'],
  emits: ['update:value', 'save'],
  setup() {
    return { onInnerClick: innerClick };
  },
  template:
    '<div class="pop"><button class="pop-inner" @click="onInnerClick"><slot name="display" :value="value" /></button></div>',
};

// The file display carries a link, like the core file display does.
const ImageCellStub = {
  name: 'ImageCell',
  props: ['value'],
  template: '<div class="image-cell"><a class="display-link" href="#x">{{ value }}</a></div>',
};

const ROOT_M2M_CELL = /^<div(?: data-v-[\w-]+="")* class="editable-cell relational"/;
const ROOT_POPOVER = /^<div(?: data-v-[\w-]+="")* class="pop"/;

/** Rendered HTML without the template comments a dev build keeps in front of the root. */
function rootHtml(wrapper: VueWrapper): string {
  return wrapper
    .html()
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

function topicPlan(): RelationalColumnPlan {
  return {
    mode: 'label-heuristic',
    targetCollection: 'topics',
    targetPk: 'id',
    fkAlias: 'slt_fk_topic',
    valuePath: 'topic',
    displayOptions: {},
    template: '{{name}}',
  };
}

const TAGS_ITEM = {
  id: 5,
  tags: [{ tags_id: { id: 1, name: 'News' } }, { tags_id: { id: 2, name: 'Tech' } }],
};

async function mountCell(props: Record<string, unknown>) {
  const { default: Cell } = await import('@/components/EditableCellRelational.vue');
  return mount(Cell, {
    props: { primaryKeyFieldName: 'id', editMode: true, ...props } as any,
    global: {
      stubs: {
        'render-display': true,
        'v-icon': true,
        'v-progress-circular': { template: '<i class="spinner" />' },
        InlineEditPopover: InlineEditPopoverStub,
        ImageCell: ImageCellStub,
      },
      directives: { tooltip: {} },
    },
  });
}

function mountTags(props: Record<string, unknown> = {}) {
  return mountCell({ item: TAGS_ITEM, fieldKey: 'tags', field: fields.tags, ...props });
}

/**
 * Vue skips a listener for an event first handled in the same millisecond the
 * listener was attached (runtime-dom `_vts <= invoker.attached`). A click sent
 * right after mount could then skip the inner element's listener for the wrong
 * reason, so tests that check whether the inner element acts let the clock move on.
 */
function afterListenersAttached(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 2));
}

function mountFile(props: Record<string, unknown> = {}) {
  return mountCell({
    item: { id: 7, attachment: 'file-1' },
    fieldKey: 'attachment',
    field: fields.attachment,
    ...props,
  });
}

describe('EditableCellRelational — drawer-editable cells (issue #61)', () => {
  it('an eligible many-to-many cell opens the drawer with its primary key and field', async () => {
    const wrapper = await mountTags({ relationalEditable: true });

    const drawerCell = wrapper.find('.drawer-editable-cell');
    expect(drawerCell.exists()).toBe(true);
    expect(drawerCell.find('.editable-cell.relational').text()).toBe('News, Tech');

    await wrapper.find('.template-display').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toEqual([[5, 'tags']]);
  });

  it('a string primary key is passed through unchanged', async () => {
    const wrapper = await mountTags({
      relationalEditable: true,
      item: { ...TAGS_ITEM, id: 'a-1' },
    });
    await wrapper.find('.drawer-editable-cell').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toEqual([['a-1', 'tags']]);
  });

  it('a primary key field other than id provides the key', async () => {
    const wrapper = await mountTags({
      relationalEditable: true,
      primaryKeyFieldName: 'slug',
      item: { ...TAGS_ITEM, id: 99, slug: 'a/b' },
    });
    await wrapper.find('.drawer-editable-cell').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toEqual([['a/b', 'tags']]);
  });

  it('a missing value of a primary key field other than id is never replaced by id', async () => {
    const wrapper = await mountTags({
      relationalEditable: true,
      primaryKeyFieldName: 'slug',
      item: { ...TAGS_ITEM, id: 99 },
    });

    expect(wrapper.find('.drawer-editable-cell').exists()).toBe(false);
    await wrapper.find('.template-display').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toBeUndefined();
  });

  it.each([
    ['false', { relationalEditable: false }],
    ['omitted', {}],
  ])('relationalEditable %s: no wrapper and today’s root element', async (_label, extra) => {
    const wrapper = await mountTags(extra);

    expect(wrapper.find('.drawer-editable-cell').exists()).toBe(false);
    expect(rootHtml(wrapper)).toMatch(ROOT_M2M_CELL);
    expect(wrapper.find('.editable-cell.relational').text()).toBe('News, Tech');

    await wrapper.find('.template-display').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toBeUndefined();
  });

  it.each([
    ['0', { ...TAGS_ITEM, id: 0 }],
    ['missing (dropped by permissions)', { tags: TAGS_ITEM.tags }],
    ['an unsaved "+"', { ...TAGS_ITEM, id: '+' }],
  ])('primary key %s: no wrapper and no event', async (_label, item) => {
    const wrapper = await mountTags({ relationalEditable: true, item });

    expect(wrapper.find('.drawer-editable-cell').exists()).toBe(false);
    expect(rootHtml(wrapper)).toMatch(ROOT_M2M_CELL);

    await wrapper.find('.template-display').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toBeUndefined();
  });

  it('while saving it shows the spinner instead of the display', async () => {
    const wrapper = await mountTags({ relationalEditable: true, saving: true });

    expect(wrapper.find('.drawer-editable-cell .spinner').exists()).toBe(true);
    expect(wrapper.find('.editable-cell.relational').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('News');
  });

  it('a single file cell captures the click before the popover and drops its lock state', async () => {
    const wrapper = await mountFile({ relationalEditable: true });

    expect(wrapper.find('.drawer-editable-cell').exists()).toBe(true);
    const popover = wrapper.findComponent({ name: 'InlineEditPopover' });
    expect(popover.exists()).toBe(true);
    expect(popover.props('editModeActive')).toBe(false);

    await afterListenersAttached();
    await wrapper.find('.pop-inner').trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toEqual([[7, 'attachment']]);
    expect(innerClick).not.toHaveBeenCalled();
  });

  // The table's own capture handler opens the row in a new tab on Ctrl/Cmd-click
  // but skips buttons, inputs, selects and checkboxes; there the cell must keep
  // today's behaviour instead of opening the drawer.
  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ])('a %s-click is left alone: no drawer, the inner element acts', async (_label, modifier) => {
    const wrapper = await mountFile({ relationalEditable: true });
    await afterListenersAttached();

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifier });
    wrapper.find('.pop-inner').element.dispatchEvent(event);

    expect(wrapper.emitted('open-relational-editor')).toBeUndefined();
    expect(innerClick).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it('a plain click on the same inner element still opens the drawer', async () => {
    const wrapper = await mountFile({ relationalEditable: true });
    await afterListenersAttached();

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    wrapper.find('.pop-inner').element.dispatchEvent(event);

    expect(wrapper.emitted('open-relational-editor')).toEqual([[7, 'attachment']]);
    expect(innerClick).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('a single file cell that is not drawer-editable keeps the popover in edit mode', async () => {
    const wrapper = await mountFile();

    expect(wrapper.find('.drawer-editable-cell').exists()).toBe(false);
    expect(rootHtml(wrapper)).toMatch(ROOT_POPOVER);
    const popover = wrapper.findComponent({ name: 'InlineEditPopover' });
    expect(popover.props('editModeActive')).toBe(true);

    await afterListenersAttached();
    await wrapper.find('.pop-inner').trigger('click');
    expect(innerClick).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('open-relational-editor')).toBeUndefined();
  });

  it('a link inside a drawer cell does not navigate and opens the drawer', async () => {
    const wrapper = await mountFile({ relationalEditable: true });
    await afterListenersAttached();

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    wrapper.find('a.display-link').element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(wrapper.emitted('open-relational-editor')).toEqual([[7, 'attachment']]);
    expect(innerClick).not.toHaveBeenCalled();
  });

  it('a planned many-to-one column is wrapped around its planned output, text unchanged', async () => {
    const props = {
      item: { id: 1, topic: { id: 4, name: 'News' }, slt_fk_topic: 4 },
      fieldKey: 'topic',
      field: fields.topic,
      relationalPlan: topicPlan(),
      foreignKey: 4,
    };
    const plain = await mountCell(props);
    const wrapper = await mountCell({ ...props, relationalEditable: true });

    expect(plain.find('.drawer-editable-cell').exists()).toBe(false);
    const drawerCell = wrapper.find('.drawer-editable-cell');
    expect(drawerCell.exists()).toBe(true);
    expect(drawerCell.find('.editable-cell.relational').exists()).toBe(true);
    expect(wrapper.text()).toBe(plain.text());
    expect(wrapper.text()).toBe('News');

    await drawerCell.trigger('click');
    expect(wrapper.emitted('open-relational-editor')).toEqual([[1, 'topic']]);
  });
});
