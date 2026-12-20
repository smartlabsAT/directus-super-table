import { describe, it, expect } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import RelationalEditorDrawer from '@/components/RelationalEditorDrawer.vue';

/* Typed stub so boolean casting matches the real global drawer-item. */
const DrawerItemStub = {
  name: 'DrawerItem',
  props: {
    active: Boolean,
    collection: String,
    primaryKey: [String, Number],
    selectedFields: Array,
    edits: Object,
    preventCancelWithEdits: Boolean,
  },
  emits: ['input', 'update:active'],
  template: '<div class="drawer-item-stub" />',
};

function mountDrawer(props: Record<string, unknown> = {}): {
  wrapper: VueWrapper;
  stub: VueWrapper;
} {
  const wrapper = mount(RelationalEditorDrawer, {
    props: {
      openingId: 3,
      active: true,
      collection: 'articles',
      primaryKey: 7,
      field: 'tags',
      edits: { tags: [1] },
      ...props,
    },
    global: { stubs: { 'drawer-item': DrawerItemStub } },
  });
  return { wrapper, stub: wrapper.findComponent(DrawerItemStub) };
}

describe('RelationalEditorDrawer', () => {
  it('passes props through to drawer-item', () => {
    const { stub } = mountDrawer();
    expect(stub.props()).toMatchObject({
      active: true,
      collection: 'articles',
      primaryKey: 7,
      selectedFields: ['tags'],
      preventCancelWithEdits: true,
      edits: { tags: [1] },
    });
  });

  it('passes active false', () => {
    const { stub } = mountDrawer({ active: false });
    expect(stub.props('active')).toBe(false);
  });

  it('emits save with the same change-set reference', () => {
    const { wrapper, stub } = mountDrawer();
    const tags = { create: [{ name: 'a' }], update: [], delete: [] };
    stub.vm.$emit('input', { id: 7, tags });
    expect(wrapper.emitted('save')).toHaveLength(1);
    expect(wrapper.emitted('save')![0][0]).toBe(tags);
  });

  it.each([[null], [0], [[]]])('emits save with falsy-ish value %j', (value) => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('input', { id: 7, tags: value });
    expect(wrapper.emitted('save')).toHaveLength(1);
    expect(wrapper.emitted('save')![0][0]).toEqual(value);
  });

  it('does not emit save without own field', () => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('input', { id: 7 });
    expect(wrapper.emitted('save')).toBeUndefined();
  });

  it('does not emit save for undefined value', () => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('input', { id: 7, tags: undefined });
    expect(wrapper.emitted('save')).toBeUndefined();
  });

  it('emits only the field value, ignoring extra keys', () => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('input', { id: 7, tags: [2], title: 'x' });
    expect(wrapper.emitted('save')![0]).toEqual([[2]]);
  });

  it('emits close with own openingId on update:active false only', () => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('update:active', true);
    expect(wrapper.emitted('close')).toBeUndefined();
    stub.vm.$emit('update:active', false);
    expect(wrapper.emitted('close')![0]).toEqual([3]);
  });

  it('does not emit save for an inherited (non-own) field', () => {
    const { wrapper, stub } = mountDrawer();
    stub.vm.$emit('input', Object.create({ tags: [1] }));
    expect(wrapper.emitted('save')).toBeUndefined();
  });

  it('uses its own field and openingId, saving before closing', () => {
    const { wrapper, stub } = mountDrawer({ field: 'children', openingId: 29 });
    const children = { create: [], update: [], delete: [4] };
    stub.vm.$emit('input', { id: 7, tags: [1], children });
    stub.vm.$emit('update:active', false);
    expect(stub.props('selectedFields')).toEqual(['children']);
    expect(wrapper.emitted('save')).toHaveLength(1);
    expect(wrapper.emitted('save')![0][0]).toBe(children);
    expect(wrapper.emitted('close')![0]).toEqual([29]);
    const order = wrapper.emitted() as Record<string, unknown[]>;
    expect(Object.keys(order).filter((k) => k === 'save' || k === 'close')).toEqual([
      'save',
      'close',
    ]);
  });

  it('stays mounted after active becomes false', async () => {
    const { wrapper, stub } = mountDrawer();
    await wrapper.setProps({ active: false });
    const again = wrapper.findComponent(DrawerItemStub);
    expect(again.exists()).toBe(true);
    expect(again.vm).toBe(stub.vm);
    expect(again.props('active')).toBe(false);
  });
});
