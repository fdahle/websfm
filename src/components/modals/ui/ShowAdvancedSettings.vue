<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed } from 'vue'
import { useStepLayout } from '../../../composables/useStepLayout.js'
import { t } from '../../../composables/useI18n.js'

// The footer's "Show advanced settings" (dev/planning/plan-dialog-layout.md): the
// advanced fields of every open step, one switch for every dialog (Settings has it in its
// own footer, for its advanced rows). A closed step stays closed. Greyed out, saying so,
// when there is nothing it would show: `none` (a Settings tab without advanced rows), or
// a dialog none of whose steps has advanced fields now (SettingsStep reports them). It
// keeps its value, for the next dialog that has some.
const props = defineProps({ none: { type: Boolean, default: false } })
const layout = useStepLayout()
const empty = computed(() => props.none || layout?.hasAdvanced?.value === false)
</script>

<template>
  <label v-if="layout" class="show-advanced" :class="{ none: empty }" :title="empty ? t('common.noAdvanced') : null">
    <input
      type="checkbox"
      class="checkbox"
      :checked="layout.showAdvanced.value && !empty"
      :disabled="empty"
      :title="empty ? t('common.noAdvanced') : null"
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
