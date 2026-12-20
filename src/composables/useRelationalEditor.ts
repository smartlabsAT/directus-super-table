/**
 * Open/close state and the save of the relational edit drawer.
 *
 * One drawer per table: every opening gets a new id (the key of a fresh drawer
 * instance). Closing only deactivates the opening; the next opening replaces it.
 * A save sends one explicit PATCH with a deep copy of the drawer's value, reloads
 * on success, reopens the drawer only after a definite rejection of the write and
 * reports every other failure as an unclear outcome.
 */

import { computed, ref, toRaw, watch, type Ref } from 'vue';
import { cloneDeep } from 'lodash';
import {
  SAVE_FAILED_TITLE,
  SAVE_UNCLEAR_TEXT,
  SAVE_UNCLEAR_TITLE,
  classifySaveFailure,
  formatSaveError,
} from '../utils/saveError';
import { savingCellKey } from '../utils/savingCellKey';

const ITEMS_ENDPOINT = '/items';

export interface RelationalEditorTarget {
  collection: string;
  primaryKey: string | number;
  field: string;
}

export interface RelationalEditorOpening extends RelationalEditorTarget {
  id: number;
  active: boolean;
  edits?: Record<string, unknown>;
}

export interface RelationalEditorNotification {
  type: 'error' | 'warning';
  title: string;
  text: string;
}

export interface RelationalEditorOptions {
  api: { patch(url: string, body: unknown): Promise<unknown> };
  /** Re-evaluated on every check; must read reactive state to keep the drawer in sync. */
  canEdit(target: RelationalEditorTarget): boolean;
  refresh(): Promise<void>;
  notify(notification: RelationalEditorNotification): void;
  /** Shared with the table's inline save; keyed by `savingCellKey`. */
  savingCells: Ref<Record<string, boolean>>;
}

export interface RelationalEditor {
  opening: Readonly<Ref<RelationalEditorOpening | null>>;
  open(target: RelationalEditorTarget): void;
  close(id: number): void;
  save(value: unknown): Promise<void>;
}

function toTarget(source: RelationalEditorTarget): RelationalEditorTarget {
  return { collection: source.collection, primaryKey: source.primaryKey, field: source.field };
}

function getSavingKey(target: RelationalEditorTarget): string {
  return savingCellKey(target.primaryKey, target.field);
}

function getItemUrl(target: RelationalEditorTarget): string {
  return `${ITEMS_ENDPOINT}/${target.collection}/${encodeURIComponent(String(target.primaryKey))}`;
}

export function useRelationalEditor(options: RelationalEditorOptions): RelationalEditor {
  const { api, canEdit, refresh, notify, savingCells } = options;

  const opening = ref<RelationalEditorOpening | null>(null);
  let lastOpeningId = 0;

  function activate(target: RelationalEditorTarget, edits?: Record<string, unknown>): void {
    lastOpeningId += 1;
    const next: RelationalEditorOpening = { ...toTarget(target), id: lastOpeningId, active: true };
    if (edits) next.edits = edits;
    opening.value = next;
  }

  function open(target: RelationalEditorTarget): void {
    if (opening.value?.active) return;
    if (!canEdit(target)) return;
    if (savingCells.value[getSavingKey(target)]) return;
    activate(target);
  }

  function close(id: number): void {
    const current = opening.value;
    if (!current || current.id !== id) return;
    current.active = false;
  }

  function clearSaving(key: string): void {
    delete savingCells.value[key];
  }

  /** save() never rejects: a failed reload is already shown by the table's own error state. */
  async function reload(): Promise<void> {
    try {
      await refresh();
    } catch {
      // Nothing to add to the table's error state.
    }
  }

  /**
   * Reopen only for the save's own opening (no other opening started since) and
   * only while the table context still allows editing the target.
   */
  function reopenAfterRejection(
    target: RelationalEditorTarget,
    openingId: number,
    value: unknown
  ): void {
    if (opening.value?.id !== openingId) return;
    if (!canEdit(target)) return;
    // drawer-item writes into its edits prop: always a fresh object per reopen.
    activate(target, { [target.field]: value });
  }

  async function save(value: unknown): Promise<void> {
    const current = opening.value;
    if (!current?.active) return;

    // Snapshot synchronously: the drawer closes and resets right after emitting.
    const target = toTarget(current);
    const openingId = current.id;
    const savingKey = getSavingKey(target);
    // One request per cell at a time (e.g. a repeated save before the close).
    if (savingCells.value[savingKey]) return;
    const copy: unknown = cloneDeep(toRaw(value));

    if (!canEdit(target)) {
      close(openingId);
      return;
    }

    savingCells.value[savingKey] = true;

    try {
      try {
        await api.patch(getItemUrl(target), { [target.field]: copy });
      } catch (error) {
        if (classifySaveFailure(error) === 'rejected') {
          // Clear first so the reopen is not blocked by the saving-key guard.
          clearSaving(savingKey);
          notify({ type: 'error', title: SAVE_FAILED_TITLE, text: formatSaveError(error) });
          reopenAfterRejection(target, openingId, copy);
          return;
        }
        notify({ type: 'warning', title: SAVE_UNCLEAR_TITLE, text: SAVE_UNCLEAR_TEXT });
      }
      await reload();
    } finally {
      clearSaving(savingKey);
    }
  }

  // Close an open drawer as soon as the table context stops allowing the edit.
  watch(
    () => {
      const current = opening.value;
      return current?.active === true && !canEdit(toTarget(current));
    },
    (editingLost) => {
      if (editingLost && opening.value) close(opening.value.id);
    }
  );

  return {
    opening: computed(() => opening.value),
    open,
    close,
    save,
  };
}
