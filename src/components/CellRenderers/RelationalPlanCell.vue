<template>
  <!-- Issue #63: output of a planned many-to-one column (see resolveRelationalCell):
       a label/key as text, or the related object / scalar key through core render-display -->
  <span v-if="cell.kind === 'text'" class="template-display">{{ cell.text }}</span>
  <!-- Keyed by the related row / scalar key: another value remounts the display,
       so a stateful core display (user popover cache) never shows a stale row -->
  <render-display
    v-else
    :key="displayKey"
    :value="cell.value"
    :display="display"
    :options="options"
    :interface="field?.interface"
    :interface-options="field?.interfaceOptions"
    :type="field?.type"
    :collection="field?.collection"
    :field="field?.field"
  />
</template>

<script lang="ts" setup>
import type { Field } from '@directus/types';
import type { RelationalCellValue } from '../../utils/relationLabel';

defineProps<{
  cell: RelationalCellValue;
  /** The field's explicit display (`user`, `formatted-value`, `raw`). */
  display: string | null;
  /** The field's display options (from the column plan). */
  options: Record<string, unknown>;
  /** Identity of the rendered value (see relationalCellIdentity). */
  displayKey?: string | number;
  field: Field | null;
}>();
</script>
