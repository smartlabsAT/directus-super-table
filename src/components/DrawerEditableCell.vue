<script setup lang="ts">
/**
 * Issue #61: turns a relational table cell into the trigger of the native item
 * drawer. Inactive, it renders only its slot (no element of its own), so cells
 * that cannot open the drawer keep their DOM. Active, the click is taken in the
 * capture phase: inner displays (popover cell, links) never act on it and its
 * default action (link navigation) is prevented. Ctrl/Cmd-clicks are left
 * untouched: the table's own capture handler opens the row in a new tab, and
 * where it skips the target (buttons, inputs, selects, checkboxes) the click
 * keeps today's behaviour instead of opening the drawer.
 */

interface Props {
  active: boolean;
  saving?: boolean;
}

defineProps<Props>();

const emit = defineEmits<{
  open: [];
}>();

function onClickCapture(event: MouseEvent): void {
  if (event.ctrlKey || event.metaKey) return;
  event.stopPropagation();
  event.preventDefault();
  emit('open');
}
</script>

<template>
  <div v-if="active" class="drawer-editable-cell" @click.capture="onClickCapture">
    <v-progress-circular v-if="saving" indeterminate small color="var(--primary)" />
    <slot v-else />
  </div>
  <slot v-else />
</template>

<style scoped>
/* Mirrors `.edit-cell.is-editable` in InlineEditPopover.vue */
.drawer-editable-cell {
  position: relative;
  min-height: 36px;
  height: 100%;
  width: 100%;
  /* super-table.vue `.table :deep(tbody .cell:not(.select):not(.drag) > *)` sets
     `display: block` on every cell child with a higher specificity; keep the flex
     centring and the column's left/center/right alignment (also for the spinner). */
  display: flex !important;
  justify-content: inherit;
  align-items: center;
  overflow: hidden;
  cursor: pointer;
  border-radius: var(--border-radius);
  transition: all var(--fast) var(--transition);
}

.drawer-editable-cell:hover {
  background-color: var(--background-highlight);
}

.drawer-editable-cell :deep(*) {
  cursor: pointer;
}

/* `.editable-cell.relational` (EditableCellRelational.vue) sets `cursor: default`
   with a higher specificity than the rule above. */
.drawer-editable-cell :deep(.editable-cell.relational) {
  cursor: pointer;
}

/* `.image-wrapper:hover` (ImageCell.vue) sets `cursor: zoom-in` beside a file thumbnail. */
.drawer-editable-cell :deep(.image-wrapper:hover) {
  cursor: pointer;
}
</style>
