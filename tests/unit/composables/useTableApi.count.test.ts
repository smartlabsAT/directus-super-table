import { describe, it, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
vi.mock('@directus/extensions-sdk', () => ({
  useApi: () => ({ get }),
}));

import { useTableApi } from '../../../src/composables/api';

beforeEach(() => {
  get.mockReset();
});

describe('useTableApi.fetchItemCount', () => {
  it('returns and stores the fetched count', async () => {
    get.mockResolvedValue({ data: { data: [{ count: 42 }] } });
    const { fetchItemCount, filterCount } = useTableApi();
    await expect(fetchItemCount('articles')).resolves.toBe(42);
    expect(filterCount.value).toBe(42);
  });

  it('treats a response without a count as unknown, not as zero', async () => {
    get.mockResolvedValueOnce({ data: { data: [{ count: 42 }] } });
    const { fetchItemCount, filterCount } = useTableApi();
    await fetchItemCount('articles');
    get.mockResolvedValueOnce({ data: { data: [] } });
    await expect(fetchItemCount('articles')).resolves.toBeUndefined();
    expect(filterCount.value).toBe(42);
  });

  it('accepts a numeric string count (PostgreSQL bigint)', async () => {
    get.mockResolvedValue({ data: { data: [{ count: '7' }] } });
    const { fetchItemCount } = useTableApi();
    await expect(fetchItemCount('articles')).resolves.toBe(7);
  });

  it('returns undefined on failure but keeps the last count for display', async () => {
    get.mockResolvedValueOnce({ data: { data: [{ count: 42 }] } });
    const { fetchItemCount, filterCount } = useTableApi();
    await fetchItemCount('articles');
    get.mockRejectedValueOnce(new Error('network'));
    await expect(fetchItemCount('articles')).resolves.toBeUndefined();
    expect(filterCount.value).toBe(42);
  });

  describe('relational filters', () => {
    const NESTED_FILTER = { topic: { translations: { title: { _icontains: 'x' } } } };
    const PRIMARY_KEY = 'id';

    it('counts distinct primary keys when the filter nests through a relation', async () => {
      get.mockResolvedValueOnce({ data: { data: [{ countDistinct: { id: 2 } }] } });
      const { fetchItemCount } = useTableApi();
      await expect(
        fetchItemCount('posts', NESTED_FILTER as any, undefined, PRIMARY_KEY)
      ).resolves.toBe(2);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get.mock.calls[0]![1].params.aggregate).toEqual({ countDistinct: PRIMARY_KEY });
    });

    it('falls back to count(*) when countDistinct is rejected', async () => {
      get
        .mockRejectedValueOnce(new Error('forbidden'))
        .mockResolvedValueOnce({ data: { data: [{ count: 8 }] } });
      const { fetchItemCount } = useTableApi();
      await expect(
        fetchItemCount('posts', NESTED_FILTER as any, undefined, PRIMARY_KEY)
      ).resolves.toBe(8);
      expect(get.mock.calls[0]![1].params.aggregate).toEqual({ countDistinct: PRIMARY_KEY });
      expect(get.mock.calls[1]![1].params.aggregate).toEqual({ count: '*' });
    });

    it('uses count(*) directly for a filter on the collection itself', async () => {
      get.mockResolvedValueOnce({ data: { data: [{ count: 3 }] } });
      const { fetchItemCount } = useTableApi();
      await expect(
        fetchItemCount('posts', { title: { _icontains: 'x' } } as any, undefined, PRIMARY_KEY)
      ).resolves.toBe(3);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get.mock.calls[0]![1].params.aggregate).toEqual({ count: '*' });
    });
  });
});
