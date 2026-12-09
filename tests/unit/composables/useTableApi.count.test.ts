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
});
