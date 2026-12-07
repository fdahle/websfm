<script setup>
import { useStepLayout } from '../../../composables/useStepLayout.js'
import { t } from '../../../composables/useI18n.js'

// The footer's "Show advanced settings" (dev/planning/plan-dialog-layout.md): the
// advanced fields of every open step, one switch for every dialog (Settings has it in its
// own footer, for its advanced rows). A closed step stays closed. `none`: there is nothing
// it would show (a Settings tab without advanced rows), so it is greyed out and says so.
defineProps({ none: { type: Boolean, default: false } })
const layout = useStepLayout()
</script>

<template>
  <label v-if="layout" class="show-advanced" :class="{ none }" :title="none ? t('common.noAdvanced') : null">
    <input
      type="checkbox"
      class="checkbox"
      :checked="layout.showAdvanced.value"
      :disabled="none"
      :title="none ? t('common.noAdvanced') : null"
      @change="(e) => layout.setShowAdvanced(e.target.checked)"
    />
    {{ t('common.showAdvanced') }}
  </label>
</template>

<style scoped>
.show-advanced {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: auto;
  font-size: 12px;
  color: var(--text-dim);
  cursor: pointer;
}
.show-advanced.none {
  opacity: 0.5;
  cursor: default;
}
</style>
