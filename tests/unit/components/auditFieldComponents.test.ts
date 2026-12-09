import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';

// Stores shaped like an `articles.user_updated` audit field (special
// `user-updated`) that owns an M2O to directus_users (issue #63).
const field = {
  collection: 'articles',
  field: 'user_updated',
  meta: { special: ['user-updated'] },
};

vi.mock('@directus/extensions-sdk', () => ({
  useStores: () => ({
    useFieldsStore: () => ({
      getField: (c: string, f: string) => {
        if (c === 'articles' && f === 'user_updated') return field;
        if (c === 'articles' && f === 'owner')
          return {
            collection: c,
            field: f,
            type: 'integer',
            interface: 'input',
            meta: { special: [] },
          };
        if (c === 'articles' && f === 'title') return { collection: c, field: f, meta: {} };
        if (c === 'directus_users') return { collection: c, field: f, meta: {} };
        return null;
      },
      getFieldsForCollection: () => [],
    }),
    useRelationsStore: () => ({
      getRelationsForField: (c: string, f: string) =>
        c === 'articles' && f === 'owner'
          ? [{ collection: 'articles', field: 'owner', related_collection: 'people' }]
          : c === 'articles' && f === 'user_updated'
            ? [
                {
                  collection: 'articles',
                  field: 'user_updated',
                  related_collection: 'directus_users',
                },
              ]
            : [],
    }),
    useUserStore: () => ({ currentUser: { language: 'en-US' } }),
  }),
  useApi: () => ({ get: vi.fn() }),
  useCollection: () => ({ primaryKeyField: { value: { field: 'id' } } }),
}));

vi.mock('@/composables/usePermissions', () => ({
  usePermissions: () => ({ canRead: () => true, canReadField: () => true, canUpdate: () => true }),
}));

beforeEach(() => vi.clearAllMocks());

describe('EditableCellRelational — audit override rendered once (issue #63)', () => {
  const renderDisplay = {
    name: 'RenderDisplayStub',
    props: ['value', 'display', 'options'],
    template: '<span class="rd" :data-display="display">{{ typeof value }}</span>',
  };

  async function mountCell(
    item: Record<string, unknown>,
    template: string,
    cellField: any = field,
    extraProps: Record<string, unknown> = {}
  ) {
    const { default: Cell } = await import('@/components/EditableCellRelational.vue');
    return mount(Cell, {
      props: {
        item,
        fieldKey: cellField.field,
        field: cellField,
        columnDisplays: { [cellField.field]: { template } },
        ...extraProps,
      },
      global: {
        stubs: {
          'render-display': renderDisplay,
          'v-icon': true,
          // The real popover needs the notifications store; the stub keeps the
          // display slot (what the cell renders) and exposes the editor marker.
          InlineEditPopover: {
            name: 'InlineEditPopover',
            props: ['value'],
            template: '<div class="pop"><slot name="display" :value="value" /></div>',
          },
        },
      },
    });
  }

  it('shows the rendered override text and never calls related-values with a string', async () => {
    const wrapper = await mountCell(
      { id: 1, user_updated: { email: 'ada@example.test' } },
      '{{email}}'
    );
    expect(wrapper.text()).toContain('ada@example.test');
    expect(wrapper.text().split('ada@example.test').length - 1).toBe(1);
    expect(wrapper.find('.rd').exists()).toBe(false);
  });

  it('resolves dotted token paths', async () => {
    const wrapper = await mountCell(
      { id: 1, user_updated: { role: { name: 'Editors' } } },
      '{{role.name}}'
    );
    expect(wrapper.text()).toContain('Editors');
    expect(wrapper.text()).not.toContain('{{');
  });

  it('prints primitive lists as before (tags)', async () => {
    const wrapper = await mountCell({ id: 1, user_updated: { tags: ['Rot', 'Blau'] } }, '{{tags}}');
    expect(wrapper.text()).toContain('Rot,Blau');
  });

  it('renders an unknown token as empty, never a literal', async () => {
    const wrapper = await mountCell({ id: 1, user_updated: { email: 'a@b.c' } }, '{{nope}}');
    expect(wrapper.text()).not.toContain('{{');
  });

  it('shows the placeholder when the relation becomes explicit null', async () => {
    const wrapper = await mountCell(
      { id: 1, user_updated: { email: 'ada@example.test' } },
      '{{email}}'
    );
    expect(wrapper.text()).toContain('ada@example.test');
    await wrapper.setProps({ item: { id: 1, user_updated: null } });
    expect(wrapper.text()).toContain('—');
    expect(wrapper.text()).not.toContain('ada@example.test');
  });

  it('keeps the InlineEditPopover for a writable FK with an override', async () => {
    const fkField = {
      collection: 'articles',
      field: 'owner',
      type: 'integer',
      interface: 'input',
      meta: { special: [] },
    };
    const wrapper = await mountCell({ id: 1, owner: { name: 'Ada' } }, '{{name}}', fkField, {
      editMode: true,
    });
    expect(wrapper.findComponent({ name: 'InlineEditPopover' }).exists()).toBe(true);
  });

  // Issue #63 / Ruling 15: an override renders as plain text only when its
  // display is absent or `related-values`; another stored display keeps the
  // pre-#63 render-display path.
  const accentField = {
    collection: 'articles',
    field: 'accent',
    type: 'string',
    interface: 'input',
    meta: {},
  };

  it('renders an override without a display or with related-values as text, once', async () => {
    for (const display of [undefined, 'related-values']) {
      const wrapper = await mountCell({ id: 1, accent: '#008800' }, '{{value}}', accentField, {
        columnDisplays: { accent: { template: '{{value}}', display } },
      });
      expect(wrapper.find('.rd').exists()).toBe(false);
      expect(wrapper.text().split('#008800').length - 1).toBe(1);
    }
  });

  it('renders an override with another stored display (color) through render-display', async () => {
    const wrapper = await mountCell({ id: 1, accent: '#008800' }, '{{value}}', accentField, {
      columnDisplays: { accent: { template: '{{value}}', display: 'color' } },
    });
    const rd = wrapper.findComponent({ name: 'RenderDisplayStub' });
    expect(rd.exists()).toBe(true);
    expect(rd.props('display')).toBe('color');
    expect(rd.props('options')).toEqual({ template: '{{value}}' });
    expect(rd.props('value')).toBe('#008800');
    expect(wrapper.find('.template-display').exists()).toBe(false);
  });

  // Pre-existing behaviour, pinned only for this narrow case: the scalar FK
  // replaces the single token, so the rendered template equals the raw key. A
  // template with literal text around the token would reach the editor as that
  // text (not pinned here).
  it('an unplanned writable FK whose override template is a single token passes the raw FK as editor value', async () => {
    const fkField = {
      collection: 'articles',
      field: 'owner',
      type: 'integer',
      interface: 'input',
      meta: { special: [] },
    };
    const wrapper = await mountCell({ id: 1, owner: 7 }, '{{name}}', fkField, { editMode: true });
    const value = wrapper.findComponent({ name: 'InlineEditPopover' }).props('value');
    expect(String(value)).toBe('7');
  });
});

describe('ColumnDisplayEditor — picker for owned M2O (issue #63)', () => {
  async function mountEditor(fieldKey: string) {
    const { default: Editor } = await import('@/components/ColumnDisplayEditor.vue');
    return mount(Editor, {
      props: {
        mode: 'add',
        initialFieldKey: fieldKey,
        collection: 'articles',
        availableFieldChoices: [{ text: fieldKey, value: fieldKey }],
      },
      global: {
        stubs: {
          TemplateFieldPicker: { template: '<div class="picker" />' },
          'v-select': true,
          'v-textarea': true,
          'v-icon': true,
          'v-button': true,
        },
        directives: { tooltip: {} },
      },
    });
  }

  it('offers the picker on the top-level audit column', async () => {
    const w = await mountEditor('user_updated');
    await w.vm.$nextTick();
    expect(w.find('.picker').exists()).toBe(true);
  });

  it('does not offer the picker for a writable FK without an audit special', async () => {
    const w = await mountEditor('owner');
    await w.vm.$nextTick();
    expect(w.find('.picker').exists()).toBe(false);
  });

  it('hides the picker on the scalar sub-column user_updated.first_name', async () => {
    const w = await mountEditor('user_updated.first_name');
    await w.vm.$nextTick();
    expect(w.find('.picker').exists()).toBe(false);
  });
});
