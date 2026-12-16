import { describe, it, expect, vi } from 'vitest';
import { ref } from 'vue';
import { useTableSort } from '@/composables/useTableSort';
import type { LayoutQuery } from '@/types/table.types';

const COLLECTION = 'pages';
const KNOWN_FIELDS = new Set(['title', 'status', 'translations']);

function makeFieldsStore() {
  return {
    getField: vi.fn((collection: string | null, field: string) => {
      if (collection !== COLLECTION) return null;
      return KNOWN_FIELDS.has(field) ? { collection, field } : null;
    }),
  };
}

// Presets saved by older versions of the layout can hold a sort in another shape than
// the string array the layout writes today; the stored value is read as-is.
function setup(storedSort: unknown) {
  const layoutQuery = ref({ sort: storedSort } as unknown as LayoutQuery);
  return useTableSort(layoutQuery, ref(COLLECTION), makeFieldsStore());
}

describe('useTableSort - stored sort shapes', () => {
  it('reads a legacy { by, desc: true } object as a descending sort', () => {
    const { sort, tableSort } = setup({ by: 'status', desc: true });

    expect(sort.value).toEqual(['-status']);
    expect(tableSort.value).toEqual({ by: 'status', desc: true });
  });

  it('reads a legacy { by, desc: false } object as an ascending sort', () => {
    const { sort, tableSort } = setup({ by: 'title', desc: false });

    expect(sort.value).toEqual(['title']);
    expect(tableSort.value).toEqual({ by: 'title', desc: false });
  });

  it('reads a comma-separated string like the Directus query parameter', () => {
    const { sort } = setup('title, -status');

    expect(sort.value).toEqual(['title', '-status']);
  });

  it('keeps the array format and strips language suffixes', () => {
    const { sort } = setup(['-translations:de-DE', 'title']);

    expect(sort.value).toEqual(['-translations', 'title']);
  });

  it.each([
    ['null', null],
    ['a number', 42],
    ['an object without by', { desc: true }],
    ['an array without strings', [1, { by: 'title' }]],
  ])('falls back to no sort for %s', (_label, storedSort) => {
    const { sort, tableSort } = setup(storedSort);

    expect(sort.value).toEqual([]);
    expect(tableSort.value).toBeNull();
  });

  it('drops a legacy sort on a deleted field', () => {
    const { sort } = setup({ by: 'obsolete_notes', desc: true });

    expect(sort.value).toEqual([]);
  });
});
