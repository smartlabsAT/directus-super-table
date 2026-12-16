<template>
  <!-- Issue #63: output of a planned many-to-one column (see resolveRelationalCell):
       a label/key as text, or the related object / scalar key through core render-display -->
  <span v-if="cell.kind === 'text'" class="template-display">{{ cell.text }}</span>
  <!-- The core `user` display sizes its avatar to 100% of its parent's height (the
       native table cell); the sized wrapper gives it that definite height, otherwise
       the avatar grows to the image's intrinsic size. For scalar displays the wrapper
       is layout-transparent (display: contents), so they keep their own ellipsis. -->
  <span v-else :class="sizedDisplay ? 'plan-display' : 'plan-display-passthrough'">
    <!-- Keyed by the related row / scalar key: another value remounts the display,
         so a stateful core display (user popover cache) never shows a stale row -->
    <render-display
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
  </span>
</template>

<script lang="ts" setup>
import type { Field } from '@directus/types';
import { computed } from 'vue';
import type { RelationalCellValue } from '../../utils/relationLabel';
import { USER_DISPLAY } from '../../utils/planRelationalColumns';

const props = defineProps<{
  cell: RelationalCellValue;
  /** The field's explicit display (`user`, `formatted-value`, `raw`). */
  display: string | null;
  /** The field's display options (from the column plan). */
  options: Record<string, unknown>;
  /** Identity of the rendered value (see relationalCellIdentity). */
  displayKey?: string | number;
  field: Field | null;
}>();

/** Only the user display sizes itself to its parent (avatar at 100% height). */
const sizedDisplay = computed<boolean>(() => props.display === USER_DISPLAY);
</script>

<style scoped>
.plan-display {
  /* Content height of a native table cell at the default 48px row
     (row height minus 2 x 8px cell padding): the core displays size to it */
  --slt-plan-display-block-size: 32px;

  display: inline-flex;
  align-items: center;
  block-size: var(--slt-plan-display-block-size);
  max-inline-size: 100%;
  overflow: hidden;
  vertical-align: middle;
}

.plan-display-passthrough {
  display: contents;
}
</style>
