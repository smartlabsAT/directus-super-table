import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Filter } from '@directus/types';

const get = vi.fn();
vi.mock('@directus/extensions-sdk', () => ({
  useApi: () => ({ get }),
}));

import { useTableApi } from '../../../src/composables/api';

beforeEach(() => {
  get.mockReset();
});

/** The `params` of the n-th `api.get` call. */
function paramsOf(call: number): Record<string, unknown> {
  return get.mock.calls[call]![1].params;
}

// Nested relational filter: crosses a relation, so the count tries countDistinct.
const NESTED_FILTER = { topic: { translations: { title: { _icontains: 'x' } } } } as Filter;

describe('useTableApi — filter sent as a JSON string', () => {
  it('sends the list filter as JSON', async () => {
    get.mockResolvedValueOnce({ data: { data: [] } });
    const { fetchItems } = useTableApi();
    await fetchItems({ collection: 'posts', fields: ['id'], filter: NESTED_FILTER });
    expect(paramsOf(0).filter).toBe('{"topic":{"translations":{"title":{"_icontains":"x"}}}}');
  });

  it('omits the list filter when none is set', async () => {
    get.mockResolvedValueOnce({ data: { data: [] } });
    const { fetchItems } = useTableApi();
    await fetchItems({ collection: 'posts', fields: ['id'] });
    expect(paramsOf(0)).not.toHaveProperty('filter');
  });

  it('sends the countDistinct and the count(*) filter as JSON', async () => {
    get
      .mockRejectedValueOnce(new Error('forbidden'))
      .mockResolvedValueOnce({ data: { data: [{ count: 3 }] } });
    const { fetchItemCount } = useTableApi();
    await expect(fetchItemCount('posts', NESTED_FILTER, undefined, 'id')).resolves.toBe(3);
    const expected = JSON.stringify(NESTED_FILTER);
    expect(paramsOf(0).aggregate).toEqual({ countDistinct: 'id' });
    expect(paramsOf(0).filter).toBe(expected);
    expect(paramsOf(1).aggregate).toEqual({ count: '*' });
    expect(paramsOf(1).filter).toBe(expected);
  });

  it('keeps a deep and wide filter intact (beyond the query-string depth and array limits)', async () => {
    // 11 levels below `filter` and 26 `_or` entries: the query-string form
    // would turn `_icontains` into a literal key and `_or` into an object.
    const wideEntries = Array.from({ length: 25 }, (_, index) => ({
      [`f${index}`]: { _icontains: 'x' },
    }));
    const filter = {
      _and: [
        { status: { _neq: 'archived' } },
        {
          _or: [
            {
              blocks: {
                _some: { post_id: { topic: { translations: { title: { _icontains: 'Berg' } } } } },
              },
            },
            ...wideEntries,
          ],
        },
      ],
    } as Filter;
    const expected =
      '{"_and":[{"status":{"_neq":"archived"}},{"_or":[' +
      '{"blocks":{"_some":{"post_id":{"topic":{"translations":{"title":{"_icontains":"Berg"}}}}}}},' +
      wideEntries.map((_, index) => `{"f${index}":{"_icontains":"x"}}`).join(',') +
      ']}]}';

    get.mockResolvedValue({ data: { data: [] } });
    const { fetchItems } = useTableApi();
    await fetchItems({ collection: 'posts', fields: ['id'], filter });
    expect(paramsOf(0).filter).toBe(expected);
  });
});
