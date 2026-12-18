import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ref } from 'vue';
import type { Field } from '@directus/types';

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

describe('useTableEdits collection switch during a save (issue #61)', () => {
  beforeEach(() => {
    add.mockReset();
    updateItem.mockReset();
  });

  it('writes every field of one save to the collection the save started in', async () => {
    let releaseFirst: () => void = () => undefined;
    updateItem
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseFirst = resolve;
          })
      )
      .mockResolvedValue(undefined);
    const collection = ref('articles');
    const primaryKeyField = ref({ field: 'id' } as Field);
    const items = ref([{ id: 7, translations: [] }]);
    const edits = useTableEdits(collection, primaryKeyField, items, vi.fn());
    edits.updateFieldValue(7, 'title', 'x');
    edits.updateFieldValue(7, 'status', 'draft');
    // Reaches the separate translations call site.
    edits.updateFieldValue(7, 'translations.description:de-DE', {
      isTranslation: true,
      language: 'de-DE',
      translationField: 'description',
      value: 'y',
    });

    const saving = edits.autoSaveEdits();
    collection.value = 'pages';
    releaseFirst();
    await saving;

    expect(updateItem.mock.calls.map((call) => [call[0], call[2]])).toEqual([
      ['articles', 'title'],
      ['articles', 'status'],
      ['articles', 'translations'],
    ]);
  });
});
