<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The cloud / mesh a tool dialog acts on: a labelled <select> over `items`, bound to
// the `id` of composables/useSourcePick.js (which keeps it on a valid item).
//   variant 'field'  (default) a SettingsField — label, select, optional hint
//           'inline' Build Mesh's one-line "Source  <pick>" row: the select when there
//                    is a choice, the single item as plain text when there is not
// `optionLabel` words each item (see useSourcePick.js for the shared ones).
import SettingsField from './SettingsField.vue'
import { cloudOptionLabel } from '../../../composables/useSourcePick.js'
import { t, tx } from '../../../composables/useI18n.js'

// `label` and `hint`: a string or a message (core/i18n); no label reads "Source".
defineProps({
  id: { type: String, required: true },
  label: { type: [String, Object], default: '' },
  hint: { type: [String, Object], default: '' },
  items: { type: Array, default: () => [] },
  optionLabel: { type: Function, default: cloudOptionLabel },
  variant: { type: String, default: 'field' },
})
const model = defineModel({ default: null })
</script>

<template>
  <div v-if="variant === 'inline'" class="source-row">
    <label class="field-label" :for="id">{{ tx(label) || t('common.source') }}</label>
    <select v-if="items.length > 1" :id="id" v-model="model" class="field-select source-select">
      <option v-for="it in items" :key="it.id" :value="it.id">{{ optionLabel(it) }}</option>
    </select>
    <span v-else-if="items.length" class="field-hint source-value">{{ optionLabel(items[0]) }}</span>
  </div>
  <SettingsField v-else :label="tx(label) || t('common.source')" :label-for="id" :hint="tx(hint)">
    <select :id="id" v-model="model" class="field-select">
      <option v-for="it in items" :key="it.id" :value="it.id">{{ optionLabel(it) }}</option>
    </select>
  </SettingsField>
</template>

<style scoped>
/* Inline: a statement or a short pick, not a settings field — label and value on one line. */
.source-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.source-value {
  /* Shrinks to the row, so a long cloud name wraps instead of running out. */
  min-width: 0;
  color: var(--text);
}
.source-select {
  flex: 1;
  min-width: 0;
}
</style>
