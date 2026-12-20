import { describe, it, expect, vi, afterEach, type Mock } from 'vitest';
import {
  computed,
  effectScope,
  isReactive,
  isReadonly,
  nextTick,
  reactive,
  ref,
  toRaw,
  type EffectScope,
  type Ref,
} from 'vue';
import { flushPromises } from '@vue/test-utils';
import {
  useRelationalEditor,
  type RelationalEditor,
  type RelationalEditorNotification,
  type RelationalEditorTarget,
} from '@/composables/useRelationalEditor';
import { canEditRelationalTarget, isRelationalEditingView } from '@/utils/relationalDrawer';
import { formatSaveError, SAVE_PERMISSION_TEXT, SAVE_UNCLEAR_TEXT } from '@/utils/saveError';

/* ------------------------------------------------------------------ helpers */

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function createDeferred<T = unknown>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Axios-style error carrying the HTTP response, as the Directus app api throws it. */
function apiError(status: number, data: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data },
  });
}

function validationError(): Error {
  return apiError(400, {
    errors: [
      {
        message: 'Value is required',
        extensions: { code: 'FAILED_VALIDATION', field: 'title', type: 'required' },
      },
    ],
  });
}

function forbiddenError(): Error {
  return apiError(403, {
    errors: [
      {
        message: "You don't have permission to access this.",
        extensions: { code: 'FORBIDDEN' },
      },
    ],
  });
}

type PatchFn = (url: string, body: unknown) => Promise<unknown>;
type CanEditFn = (target: RelationalEditorTarget) => boolean;

interface Harness {
  editor: RelationalEditor;
  patch: Mock<PatchFn>;
  refresh: Mock<() => Promise<void>>;
  notify: Mock<(notification: RelationalEditorNotification) => void>;
  savingCells: Ref<Record<string, boolean>>;
}

const scopes: EffectScope[] = [];

afterEach(() => {
  while (scopes.length > 0) scopes.pop()?.stop();
});

function setup(canEdit: CanEditFn = () => true): Harness {
  const patch = vi.fn<PatchFn>().mockResolvedValue({ data: { data: {} } });
  const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const notify = vi.fn<(notification: RelationalEditorNotification) => void>();
  const savingCells = ref<Record<string, boolean>>({});
  const scope = effectScope();
  scopes.push(scope);
  const editor = scope.run(() =>
    useRelationalEditor({ api: { patch }, canEdit, refresh, notify, savingCells })
  );
  if (!editor) throw new Error('useRelationalEditor did not return an editor');
  return { editor, patch, refresh, notify, savingCells };
}

function currentId(harness: Harness): number {
  const id = harness.editor.opening.value?.id;
  if (id === undefined) throw new Error('expected an opening');
  return id;
}

/** Table context driven by refs, checked through the real Task 1 rule. */
interface TableContext {
  collection: Ref<string>;
  editMode: Ref<boolean>;
  readonlyView: Ref<boolean>;
  versionQuery: Ref<string | undefined>;
  updatableFields: Ref<string[]>;
  canEdit: CanEditFn;
}

function createTableContext(): TableContext {
  const collection = ref('articles');
  const editMode = ref(true);
  const readonlyView = ref(false);
  const versionQuery = ref<string | undefined>(undefined);
  const updatableFields = ref<string[]>(['tags']);
  const viewAllowed = computed(() =>
    isRelationalEditingView({
      editMode: editMode.value,
      readonly: readonlyView.value,
      primaryKeyField: 'id',
      versioned: true,
      versionQuery: versionQuery.value,
    })
  );
  const canEdit: CanEditFn = (target) =>
    canEditRelationalTarget(target, {
      collection: collection.value,
      viewAllowed: viewAllowed.value,
      isColumnEditable: (field) => updatableFields.value.includes(field),
    });
  return { collection, editMode, readonlyView, versionQuery, updatableFields, canEdit };
}

const TARGET_A: RelationalEditorTarget = { collection: 'articles', primaryKey: 7, field: 'tags' };
const TARGET_B: RelationalEditorTarget = { collection: 'articles', primaryKey: 8, field: 'tags' };
const KEY_A = '7_tags';
const KEY_B = '8_tags';

/* --------------------------------------------------------------------- open */

describe('useRelationalEditor open', () => {
  it('opens the target with a new, strictly increasing id and replaces only an inactive opening', () => {
    const h = setup();
    expect(h.editor.opening.value).toBeNull();

    h.editor.open(TARGET_A);
    const firstId = currentId(h);
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id: firstId, active: true });

    h.editor.close(firstId);
    h.editor.open(TARGET_B);
    const secondId = currentId(h);
    expect(secondId).toBeGreaterThan(firstId);
    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: secondId, active: true });
  });

  it('ignores open while an opening is active', () => {
    const h = setup();
    h.editor.open(TARGET_A);
    const id = currentId(h);

    h.editor.open(TARGET_B);

    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: true });
  });

  it('ignores open when canEdit is false for the target', () => {
    const h = setup((target) => target.primaryKey !== TARGET_B.primaryKey);
    h.editor.open(TARGET_B);
    expect(h.editor.opening.value).toBeNull();

    h.editor.open(TARGET_A);
    const id = currentId(h);
    h.editor.close(id);
    h.editor.open(TARGET_B);

    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
  });

  it('ignores open while the target cell is saving, including the same cell during its drawer save', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    const pending = h.editor.save(['x']);
    h.editor.close(id);

    h.editor.open(TARGET_A);
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });

    h.savingCells.value[KEY_B] = true;
    h.editor.open(TARGET_B);
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });

    pendingPatch.resolve({ data: { data: {} } });
    await pending;
    h.editor.open(TARGET_A);
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id: currentId(h), active: true });
    expect(currentId(h)).toBeGreaterThan(id);
  });

  it('exposes the opening read-only', () => {
    const h = setup();
    expect(isReadonly(h.editor.opening)).toBe(true);
  });
});

/* -------------------------------------------------------------------- close */

describe('useRelationalEditor close', () => {
  it('deactivates the opening and keeps it (never null)', () => {
    const h = setup();
    h.editor.open(TARGET_A);
    const id = currentId(h);

    h.editor.close(id);

    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
  });

  it('ignores a close carrying an older opening id', () => {
    const h = setup();
    h.editor.open(TARGET_A);
    const idA = currentId(h);
    h.editor.close(idA);
    h.editor.open(TARGET_B);
    const idB = currentId(h);

    h.editor.close(idA);

    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: idB, active: true });
  });
});

/* --------------------------------------------------------------------- save */

describe('useRelationalEditor save', () => {
  it('acts only on an active opening', async () => {
    const h = setup();
    await h.editor.save(['x']);

    h.editor.open(TARGET_A);
    h.editor.close(currentId(h));
    await h.editor.save(['x']);

    expect(h.patch).not.toHaveBeenCalled();
    expect(h.savingCells.value).toEqual({});
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it('closes and sends nothing when canEdit fails for the snapshot at save time', async () => {
    // A plain (non-reactive) flag: only the save-time check can notice the change.
    let allowed = true;
    const h = setup(() => allowed);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    allowed = false;

    await h.editor.save(['x']);

    expect(h.patch).not.toHaveBeenCalled();
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
    expect(h.savingCells.value).toEqual({});
    expect(h.refresh).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it('marks the cell as saving and sends one PATCH with the encoded primary key', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open({ collection: 'articles', primaryKey: 'a/b', field: 'tags' });
    const value = { create: [], update: [], delete: [5] };

    const pending = h.editor.save(value);

    expect(h.savingCells.value).toEqual({ 'a/b_tags': true });
    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(h.patch).toHaveBeenCalledWith('/items/articles/a%2Fb', { tags: value });

    pendingPatch.resolve({ data: { data: {} } });
    await pending;
    expect(h.patch).toHaveBeenCalledTimes(1);
  });

  it('sends nothing for a second save while the same cell is still saving', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);

    const first = h.editor.save(['x']);
    const second = h.editor.save(['y']);
    h.editor.close(id);
    await second;

    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(h.savingCells.value).toEqual({ [KEY_A]: true });

    pendingPatch.resolve({ data: { data: {} } });
    await first;

    expect(h.patch).toHaveBeenCalledTimes(1);
    expect(h.patch).toHaveBeenCalledWith('/items/articles/7', { tags: ['x'] });
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.savingCells.value).toEqual({});
  });

  it.each([
    ['a success', (): Promise<unknown> => Promise.resolve({ data: { data: {} } })],
    ['an unclear outcome', (): Promise<unknown> => Promise.reject(apiError(502, 'Bad Gateway'))],
  ])(
    'resolves, clears the saving key and does not reopen when the reload after %s fails',
    async (_outcome, respond) => {
      const h = setup();
      h.patch.mockImplementationOnce(respond);
      h.refresh.mockRejectedValueOnce(new Error('Reload failed'));
      h.editor.open(TARGET_A);
      const id = currentId(h);

      const pending = h.editor.save(['x']);
      h.editor.close(id);

      await expect(pending).resolves.toBeUndefined();
      expect(h.refresh).toHaveBeenCalledTimes(1);
      expect(h.savingCells.value).toEqual({});
      expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
    }
  );

  it('snapshots target and opening id at save start so a following close and a new opening do not change it', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const idA = currentId(h);

    const pending = h.editor.save([1, 2]);
    h.editor.close(idA);
    h.editor.open(TARGET_B);
    const idB = currentId(h);

    expect(h.savingCells.value).toEqual({ [KEY_A]: true });
    pendingPatch.resolve({ data: { data: {} } });
    await pending;

    expect(h.patch).toHaveBeenCalledWith('/items/articles/7', { tags: [1, 2] });
    expect(h.savingCells.value).toEqual({});
    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: idB, active: true });
  });

  it('on success awaits refresh once, never reopens and keeps the saving key until the reload ends', async () => {
    const h = setup();
    const pendingRefresh = createDeferred<void>();
    h.refresh.mockReturnValueOnce(pendingRefresh.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    let settled = false;

    const pending = h.editor.save(['x']).then(() => {
      settled = true;
    });
    h.editor.close(id);
    await flushPromises();

    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    expect(h.savingCells.value).toEqual({ [KEY_A]: true });

    pendingRefresh.resolve();
    await pending;

    expect(settled).toBe(true);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.savingCells.value).toEqual({});
    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
    expect(h.notify).not.toHaveBeenCalled();
  });

  it.each([
    ['a success', (): Promise<unknown> => Promise.resolve({ data: { data: {} } })],
    ['a definite rejection', (): Promise<unknown> => Promise.reject(validationError())],
    ['an unclear outcome', (): Promise<unknown> => Promise.reject(apiError(502, 'Bad Gateway'))],
  ])('clears the saving key after %s', async (_outcome, respond) => {
    const h = setup();
    h.patch.mockImplementationOnce(respond);
    h.editor.open(TARGET_A);
    const id = currentId(h);

    const pending = h.editor.save(['x']);
    expect(h.savingCells.value).toEqual({ [KEY_A]: true });
    h.editor.close(id);
    await pending;

    expect(h.savingCells.value).toEqual({});
  });

  it('deep-copies the saved value so later changes to the original reach neither the body nor the reopen', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    const original = reactive({
      create: [{ name: 'a' }],
      update: [] as unknown[],
      delete: [] as unknown[],
    });

    const pending = h.editor.save(original);
    h.editor.close(id);
    original.create[0].name = 'changed';
    pendingPatch.reject(validationError());
    await pending;

    const body = h.patch.mock.calls[0][1] as { tags: { create: { name: string }[] } };
    expect(isReactive(body.tags)).toBe(false);
    expect(body.tags.create[0].name).toBe('a');
    const reopened = h.editor.opening.value;
    expect(reopened?.active).toBe(true);
    const edits = reopened?.edits as { tags: { create: { name: string }[] } };
    expect(edits.tags.create[0].name).toBe('a');
  });
});

/* -------------------------------------------------------- definite rejection */

describe('useRelationalEditor definite rejection', () => {
  it.each([
    ['FAILED_VALIDATION/400', validationError, 'Value is required'],
    ['FORBIDDEN/403', forbiddenError, SAVE_PERMISSION_TEXT],
  ])(
    'on %s clears the saving key, notifies the error, then reopens with the copy and a new id',
    async (_label, makeError, expectedText) => {
      const h = setup();
      const error = makeError();
      const pendingPatch = createDeferred();
      h.patch.mockReturnValueOnce(pendingPatch.promise);
      h.editor.open(TARGET_A);
      const id = currentId(h);
      const order: string[] = [];
      h.notify.mockImplementation(() => {
        const opening = h.editor.opening.value;
        order.push(
          `notify saving=${String(h.savingCells.value[KEY_A] === true)} ` +
            `opening=${String(opening?.id === id && opening.active === false)}`
        );
      });
      const value = { create: [], update: [{ id: 3, name: 'b' }], delete: [] };

      const pending = h.editor.save(value);
      h.editor.close(id);
      pendingPatch.reject(error);
      await pending;

      expect(order).toEqual(['notify saving=false opening=true']);
      expect(h.notify).toHaveBeenCalledTimes(1);
      expect(h.notify).toHaveBeenCalledWith({
        type: 'error',
        title: 'Save failed',
        text: formatSaveError(error),
      });
      expect(formatSaveError(error)).toBe(expectedText);
      const reopened = h.editor.opening.value;
      expect(reopened).toEqual({
        ...TARGET_A,
        id: expect.any(Number),
        active: true,
        edits: { tags: value },
      });
      expect(reopened?.id).toBeGreaterThan(id);
      expect(h.refresh).not.toHaveBeenCalled();
      expect(h.savingCells.value).toEqual({});
    }
  );

  it('builds a fresh edits object for each reopen and lets the reopened drawer save again', async () => {
    const h = setup();
    h.patch.mockRejectedValue(validationError());
    h.editor.open(TARGET_A);
    const firstId = currentId(h);

    let pending = h.editor.save(['x']);
    h.editor.close(firstId);
    await pending;
    const firstBody = h.patch.mock.calls[0][1];
    const firstReopen = h.editor.opening.value;
    const firstEdits = toRaw(firstReopen?.edits);
    expect(firstReopen?.active).toBe(true);
    expect(firstEdits).not.toBe(firstBody);

    // The drawer emits its (prefilled) edits value on save, then closes.
    const secondId = currentId(h);
    pending = h.editor.save(firstReopen?.edits?.tags);
    expect(h.savingCells.value).toEqual({ [KEY_A]: true });
    h.editor.close(secondId);
    await pending;

    expect(h.patch).toHaveBeenCalledTimes(2);
    const secondBody = h.patch.mock.calls[1][1];
    expect(secondBody).toEqual({ tags: ['x'] });
    const secondReopen = h.editor.opening.value;
    expect(secondReopen?.active).toBe(true);
    expect(secondReopen?.id).toBeGreaterThan(secondId);
    const secondEdits = toRaw(secondReopen?.edits);
    expect(secondEdits).toEqual({ tags: ['x'] });
    expect(secondEdits).not.toBe(firstEdits);
    expect(secondEdits).not.toBe(secondBody);
  });

  it('a delayed rejection for A after B opened keeps B (same id, active)', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const idA = currentId(h);
    const pending = h.editor.save(['x']);
    h.editor.close(idA);
    h.editor.open(TARGET_B);
    const idB = currentId(h);
    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: idB, active: true });

    pendingPatch.reject(validationError());
    await pending;

    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: idB, active: true });
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', title: 'Save failed' })
    );
    expect(h.savingCells.value).toEqual({});
  });

  it('a delayed rejection for A after B opened and closed again does not reopen (B stays inactive)', async () => {
    const h = setup();
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const idA = currentId(h);
    const pending = h.editor.save(['x']);
    h.editor.close(idA);
    h.editor.open(TARGET_B);
    const idB = currentId(h);
    h.editor.close(idB);

    pendingPatch.reject(validationError());
    await pending;

    expect(h.editor.opening.value).toEqual({ ...TARGET_B, id: idB, active: false });
    expect(h.savingCells.value).toEqual({});
  });

  it('saves again after the native drawer writes the primary key into the reopened edits', async () => {
    const h = setup();
    h.patch.mockRejectedValueOnce(validationError());
    h.editor.open(TARGET_A);
    const firstId = currentId(h);
    let pending = h.editor.save(['x']);
    h.editor.close(firstId);
    await pending;

    const reopened = h.editor.opening.value;
    const edits = reopened?.edits;
    if (!reopened?.active || !edits) throw new Error('expected an active reopened drawer');
    const reopenedId = reopened.id;
    // drawer-item writes the primary key into the object it got as `edits` before emitting.
    edits.id = TARGET_A.primaryKey;
    expect(edits.id).toBe(TARGET_A.primaryKey);

    pending = h.editor.save(edits.tags);
    h.editor.close(reopenedId);
    await pending;

    expect(h.patch).toHaveBeenCalledTimes(2);
    expect(h.patch.mock.calls[0][1]).toEqual({ tags: ['x'] });
    expect(h.patch.mock.calls[1]).toEqual(['/items/articles/7', { tags: ['x'] }]);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.editor.opening.value).toMatchObject({ id: reopenedId, active: false });
    expect(h.savingCells.value).toEqual({});
  });

  it('with overlapping saves on two cells only the latest opening reopens and each saving key clears on its own', async () => {
    const h = setup();
    const patchA = createDeferred();
    const patchB = createDeferred();
    h.patch.mockReturnValueOnce(patchA.promise).mockReturnValueOnce(patchB.promise);

    h.editor.open(TARGET_A);
    const idA = currentId(h);
    const pendingA = h.editor.save(['a']);
    h.editor.close(idA);
    h.editor.open(TARGET_B);
    const idB = currentId(h);
    const pendingB = h.editor.save(['b']);
    h.editor.close(idB);
    expect(h.savingCells.value).toEqual({ [KEY_A]: true, [KEY_B]: true });

    patchB.reject(validationError());
    await pendingB;

    const reopenedBId = currentId(h);
    expect(reopenedBId).toBeGreaterThan(idB);
    expect(h.editor.opening.value).toEqual({
      ...TARGET_B,
      id: reopenedBId,
      active: true,
      edits: { tags: ['b'] },
    });
    expect(h.savingCells.value).toEqual({ [KEY_A]: true });

    patchA.reject(validationError());
    await pendingA;

    expect(h.editor.opening.value).toEqual({
      ...TARGET_B,
      id: reopenedBId,
      active: true,
      edits: { tags: ['b'] },
    });
    expect(h.savingCells.value).toEqual({});
    expect(h.notify).toHaveBeenCalledTimes(2);
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ unclear outcome */

describe('useRelationalEditor unclear outcome', () => {
  it.each([
    [
      'an unknown 400 (MY_HOOK_ERROR)',
      (): Error =>
        apiError(400, {
          errors: [{ message: 'Read hook failed', extensions: { code: 'MY_HOOK_ERROR' } }],
        }),
    ],
    [
      'INTERNAL_SERVER_ERROR/500',
      (): Error =>
        apiError(500, {
          errors: [
            {
              message: 'An unexpected error occurred.',
              extensions: { code: 'INTERNAL_SERVER_ERROR' },
            },
          ],
        }),
    ],
    ['a bare 502', (): Error => apiError(502, '<html>502 Bad Gateway</html>')],
    ['a bare 504', (): Error => apiError(504, '<html>504 Gateway Time-out</html>')],
    [
      'no response (network error)',
      (): Error => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }),
    ],
  ])(
    'on %s with a create change set warns, reloads once and does not reopen',
    async (_label, makeError) => {
      const h = setup();
      const pendingPatch = createDeferred();
      h.patch.mockReturnValueOnce(pendingPatch.promise);
      h.editor.open(TARGET_A);
      const id = currentId(h);

      const pending = h.editor.save({ create: [{ name: 'new tag' }], update: [], delete: [] });
      h.editor.close(id);
      pendingPatch.reject(makeError());
      await pending;

      expect(h.notify).toHaveBeenCalledTimes(1);
      expect(h.notify).toHaveBeenCalledWith({
        type: 'warning',
        title: 'Save not confirmed',
        text: SAVE_UNCLEAR_TEXT,
      });
      expect(h.refresh).toHaveBeenCalledTimes(1);
      expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
      expect(h.savingCells.value).toEqual({});
    }
  );
});

/* ------------------------------------------------------------ context change */

describe('useRelationalEditor context change during a running save', () => {
  it('reopens after a rejection when the table context is unchanged (control)', async () => {
    const context = createTableContext();
    const h = setup(context.canEdit);
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    const pending = h.editor.save(['x']);
    h.editor.close(id);

    pendingPatch.reject(validationError());
    await pending;

    expect(h.editor.opening.value?.active).toBe(true);
    expect(currentId(h)).toBeGreaterThan(id);
  });

  it.each([
    ['edit mode is turned off', (c: TableContext): void => void (c.editMode.value = false)],
    ['the view becomes read-only', (c: TableContext): void => void (c.readonlyView.value = true)],
    [
      'the view switches to a draft version',
      (c: TableContext): void => void (c.versionQuery.value = 'draft'),
    ],
    [
      'the update permission is revoked',
      (c: TableContext): void => void (c.updatableFields.value = []),
    ],
    [
      'the table switches to pages with the same key and field names',
      (c: TableContext): void => void (c.collection.value = 'pages'),
    ],
  ])('does not reopen after a rejection when %s', async (_label, flip) => {
    const context = createTableContext();
    const h = setup(context.canEdit);
    const pendingPatch = createDeferred();
    h.patch.mockReturnValueOnce(pendingPatch.promise);
    h.editor.open(TARGET_A);
    const id = currentId(h);
    const pending = h.editor.save(['x']);
    h.editor.close(id);

    flip(context);
    await nextTick();
    pendingPatch.reject(validationError());
    await pending;

    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', title: 'Save failed' })
    );
    expect(h.refresh).not.toHaveBeenCalled();
    expect(h.savingCells.value).toEqual({});
  });
});

/* ------------------------------------------------------------ while open */

describe('useRelationalEditor while open', () => {
  it('deactivates the opening as soon as a canEdit dependency turns false, without a PATCH', async () => {
    const allowed = ref(true);
    const h = setup(() => allowed.value);
    h.editor.open(TARGET_A);
    const id = currentId(h);

    allowed.value = false;
    await nextTick();

    expect(h.editor.opening.value).toEqual({ ...TARGET_A, id, active: false });
    expect(h.patch).not.toHaveBeenCalled();
  });
});
