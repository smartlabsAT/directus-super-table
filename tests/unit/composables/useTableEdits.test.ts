import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ref } from 'vue';

const add = vi.fn();
const updateItem = vi.fn();

vi.mock('@directus/extensions-sdk', () => ({
  useStores: () => ({ useNotificationsStore: () => ({ add }) }),
}));

vi.mock('@/composables/api', () => ({
  useTableApi: () => ({ updateItem }),
}));

import { useTableEdits } from '@/composables/useTableEdits';

describe('useTableEdits save failure', () => {
  beforeEach(() => {
    add.mockReset();
    updateItem.mockReset();
  });

  it('shows the server message with the shared title', async () => {
    updateItem.mockRejectedValue({
      response: {
        status: 400,
        data: { errors: [{ message: 'Invalid value', extensions: { code: 'FAILED_VALIDATION' } }] },
      },
    });
    const edits = useTableEdits(ref('articles'), ref(undefined), ref([]), vi.fn());
    edits.updateFieldValue(1, 'title', 'x');
    await edits.autoSaveEdits();
    expect(add).toHaveBeenCalledWith({ type: 'error', title: 'Save failed', text: 'Invalid value' });
  });
});
