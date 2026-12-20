/**
 * Issue #61: a collection switch clears the rows at once. While a manual sort
 * (`POST /utils/sort/<collection>`) is pending, the fingerprint watcher skips
 * scheduling; the switch itself must still load the new collection's rows, or
 * the table stays empty until a manual refresh.
 *
 * Mounts the real super-table.vue with stubbed Directus composables, stores
 * and child components; only the data layer (`useTableApi`) is a spy.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { computed, ref, unref, type Ref } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

interface FetchOptions {
  collection: string;
}

const ROWS: Record<string, Array<Record<string, unknown>>> = {
  articles: [
    { id: 1, title: 'First article' },
    { id: 2, title: 'Second article' },
  ],
  pages: [{ id: 7, title: 'Home' }],
};

const fetchItems = vi.fn(async (options: FetchOptions) => ({ data: ROWS[options.collection] }));
const fetchItemCount = vi.fn(
  async (collection: string): Promise<number> => ROWS[collection]?.length ?? 0
);
const sortPost = vi.fn();

const titleField = (collection: string) => ({
  collection,
  field: 'title',
  type: 'string',
  name: 'Title',
  meta: { interface: 'input' },
});

const fieldsStore = {
  getField: (collection: string, field: string) =>
    field === 'title' || field === 'id' ? { ...titleField(collection), field } : null,
};
const allowAll = { access: 'full', fields: ['*'] };
const permissionsStore = {
  permissions: {
    articles: { read: allowAll, update: allowAll },
    pages: { read: allowAll, update: allowAll },
  },
};

vi.mock('@directus/extensions-sdk', () => ({
  useStores: () => ({
    useFieldsStore: () => fieldsStore,
    useRelationsStore: () => ({ getRelationsForField: () => [] }),
    useNotificationsStore: () => ({ add: vi.fn() }),
    usePermissionsStore: () => permissionsStore,
    useUserStore: () => ({ currentUser: { language: 'en-US' } }),
  }),
  useCollection: (collection: Ref<string> | string) => ({
    primaryKeyField: computed(() => ({ field: 'id' })),
    fields: computed(() => [titleField(unref(collection))]),
    sortField: computed(() => null),
    info: computed(() => ({ collection: unref(collection), meta: { versioning: false } })),
  }),
  useApi: () => ({ get: vi.fn(), post: sortPost, patch: vi.fn() }),
  useSync: <T>(props: Record<string, T>, key: string, emit: (e: string, v: T) => void) => ({
    get value(): T {
      return props[key]!;
    },
    set value(v: T) {
      emit(`update:${key}`, v);
    },
  }),
}));

vi.mock('@/composables/api', () => ({
  useTableApi: () => ({
    loading: computed(() => false),
    error: computed(() => null),
    filterCount: ref(0),
    fetchItems,
    fetchItemCount,
    fetchLanguages: vi.fn(async () => null),
    updateItem: vi.fn(),
  }),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn(), resolve: vi.fn(() => ({ href: '' })) }),
}));

const VTableStub = {
  name: 'VTableStub',
  props: { items: { type: Array, default: () => [] } },
  emits: ['manual-sort'],
  template: '<div class="v-table-stub" />',
};

async function mountTable(): Promise<VueWrapper> {
  const { default: SuperTable } = await import('@/super-table.vue');
  const wrapper = mount(SuperTable, {
    props: {
      collection: 'articles',
      layoutOptions: {},
      layoutQuery: { fields: ['title'], page: 1, limit: 25 },
    } as any,
    global: {
      stubs: {
        'v-table': VTableStub,
        QuickFilters: true,
        RenameFieldDialog: true,
        LanguageSelectionDialog: true,
        RelationalEditorDrawer: true,
        'v-input': true,
        'v-icon': true,
        'v-button': true,
        'v-pagination': true,
        'v-select': true,
        'v-menu': true,
        'v-field-list': true,
        'v-list': true,
        'v-list-item': true,
        'v-list-item-icon': true,
        'v-list-item-content': true,
        'v-divider': true,
      },
      directives: { tooltip: {} },
    },
  });
  await flushPromises();
  return wrapper;
}

function fetchedCollections(): string[] {
  return fetchItems.mock.calls.map(([options]) => options.collection);
}

/** Rows handed to the table; none while the table is not rendered (empty state). */
function shownRows(wrapper: VueWrapper): unknown[] {
  const table = wrapper.findComponent(VTableStub);
  return table.exists() ? (table.props('items') as unknown[]) : [];
}

describe('super-table.vue collection switch during a manual sort (issue #61)', () => {
  let wrapper: VueWrapper | null = null;

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    fetchItems.mockClear();
    fetchItemCount.mockClear();
    sortPost.mockReset();
  });

  it('loads the new collection although the sort request is still pending', async () => {
    wrapper = await mountTable();
    expect(fetchedCollections()).toEqual(['articles']);

    let finishSort: () => void = () => undefined;
    sortPost.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishSort = resolve;
        })
    );
    wrapper.findComponent(VTableStub).vm.$emit('manual-sort', { item: 1, to: 2 });
    await flushPromises();
    expect(sortPost).toHaveBeenCalledWith('/utils/sort/articles', { item: 1, to: 2 });

    // Same page number, only the collection changes while the POST is pending.
    await wrapper.setProps({ collection: 'pages' });
    await flushPromises();

    expect(fetchedCollections()).toEqual(['articles', 'pages']);

    finishSort();
    await flushPromises();
  });

  it('never shows a late list of the previous collection', async () => {
    wrapper = await mountTable();
    expect(shownRows(wrapper)).toEqual(ROWS.articles);

    // A reload of articles whose list arrives only after the switch; the pages
    // list is held too, so the state in between is observable.
    const finish: Record<string, () => void> = {};
    const heldFetch = (options: FetchOptions): Promise<{ data: unknown }> =>
      new Promise((resolve) => {
        finish[options.collection] = () => resolve({ data: ROWS[options.collection] });
      });
    fetchItems.mockImplementationOnce(heldFetch).mockImplementationOnce(heldFetch);
    window.dispatchEvent(
      new CustomEvent('refresh-collection', { detail: { collection: 'articles' } })
    );
    await flushPromises();
    expect(fetchedCollections()).toEqual(['articles', 'articles']);

    await wrapper.setProps({ collection: 'pages' });
    expect(shownRows(wrapper)).toEqual([]);

    finish.articles();
    await flushPromises();
    expect(shownRows(wrapper)).toEqual([]);
    expect(fetchedCollections()).toEqual(['articles', 'articles', 'pages']);

    finish.pages();
    await flushPromises();
    expect(shownRows(wrapper)).toEqual(ROWS.pages);
  });

  it('sends exactly one list request for a plain switch', async () => {
    wrapper = await mountTable();
    await wrapper.setProps({ collection: 'pages' });
    await flushPromises();

    expect(fetchedCollections()).toEqual(['articles', 'pages']);
    expect(fetchItemCount).toHaveBeenCalledTimes(2);
  });
});
