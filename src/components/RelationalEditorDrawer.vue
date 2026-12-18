<script setup lang="ts">
/**
 * Wraps the globally registered Directus `drawer-item` for one relational
 * field and reduces its output to a single `save(value)` event. The wrapper
 * never unmounts itself; the host keeps it mounted with `active: false` after
 * a close and replaces it (new key) on the next opening.
 */

interface Props {
  openingId: number;
  active: boolean;
  collection: string;
  primaryKey: string | number;
  field: string;
  edits?: Record<string, unknown>;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  save: [value: unknown];
  close: [openingId: number];
}>();

/** drawer-item emits the whole edits object (incl. the primary key it adds). */
function onInput(edits: Record<string, unknown> | null | undefined): void {
  if (!edits || !Object.prototype.hasOwnProperty.call(edits, props.field)) return;
  const value = edits[props.field];
  if (value === undefined) return;
  emit('save', value);
}

function onActiveUpdate(active: boolean): void {
  if (!active) emit('close', props.openingId);
}
</script>

<template>
  <drawer-item
    :active="active"
    :collection="collection"
    :primary-key="primaryKey"
    :selected-fields="[field]"
    :edits="edits"
    :prevent-cancel-with-edits="true"
    @input="onInput"
    @update:active="onActiveUpdate"
  />
</template>
