<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// Settings the assistant suggests for a dialog (core/assistant/suggestions.js), as a card:
// each change with its old and new value and its reason, ticked to apply. Apply fills the
// ticked ones into the open dialog; nothing runs until the user presses the dialog's Run.
// Shown in the dialog's Suggest… box and in the chat (where Apply waits for the dialog to
// be open).
import { computed } from 'vue'
import { useAssistant } from '../../composables/useAssistant.js'
import { openDialog } from '../../composables/openDialogs.js'
import { t, useI18n } from '../../composables/useI18n.js'

const props = defineProps({ part: { type: Object, required: true } })
const assistant = useAssistant()
const { locale } = useI18n()

function show(v) {
  if (v === null || v === undefined) return t('assistant.suggest.auto')
  if (typeof v === 'boolean') return v ? t('assistant.suggest.on') : t('assistant.suggest.off')
  if (typeof v === 'number') return v.toLocaleString(locale.value)
  if (Array.isArray(v)) return v.map(show).join(', ')
  return String(v)
}
const ticked = computed(() => props.part.rows.filter((r) => r.checked))
const applyReason = computed(() => {
  if (!openDialog(props.part.op)) return t('assistant.suggest.openFirst', { title: props.part.title })
  if (!ticked.value.length) return t('assistant.suggest.noneTicked')
  return ''
})
</script>

<template>
  <div class="suggestion" :class="part.status">
    <span class="suggestion-head">{{ t('assistant.suggest.heading', { title: part.title }) }}</span>
    <ul class="suggestion-rows">
      <li v-for="r in part.rows" :key="r.key">
        <label class="suggestion-row">
          <input
            v-model="r.checked"
            type="checkbox"
            class="checkbox"
            :disabled="part.status !== 'pending'"
            :title="part.status !== 'pending' ? t('assistant.suggest.done') : null"
          />
          <span class="suggestion-label">{{ r.label }}</span>
          <span class="suggestion-change">{{ show(r.from) }} → {{ show(r.to) }}</span>
        </label>
        <p v-if="r.reason" class="suggestion-reason">{{ r.reason }}</p>
      </li>
    </ul>
    <div v-if="part.status === 'pending'" class="suggestion-actions">
      <button
        class="btn btn-primary"
        :disabled="!!applyReason"
        :title="applyReason || t('assistant.suggest.applyTitle')"
        @click="assistant.applySuggestion(part)"
      >
        {{ t('assistant.suggest.apply') }}
      </button>
      <button class="btn" :title="t('assistant.suggest.discardTitle')" @click="assistant.discardSuggestion(part)">
        {{ t('assistant.suggest.discard') }}
      </button>
    </div>
    <p v-else class="suggestion-status">
      {{
        part.status === 'applied'
          ? t('assistant.suggest.applied', { n: part.applied.length })
          : part.status === 'void'
            ? t('assistant.suggest.void')
            : t('assistant.suggest.discarded')
      }}
    </p>
  </div>
</template>

<style scoped>
.suggestion {
  margin: 6px 0;
  padding: 8px 10px;
  border: 1px solid var(--panel-border);
  border-left: 3px solid var(--accent);
  border-radius: 4px;
  font-size: 12px;
}
.suggestion.discarded {
  border-left-color: var(--panel-border);
  opacity: 0.7;
}
.suggestion-head {
  display: block;
  color: var(--text-dim);
  font-size: 11px;
}
.suggestion-rows {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}
.suggestion-rows li + li {
  margin-top: 6px;
}
.suggestion-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}
.suggestion-label {
  font-weight: 600;
}
.suggestion-change {
  font-variant-numeric: tabular-nums;
}
.suggestion-reason {
  margin: 2px 0 0 22px;
  color: var(--text-dim);
}
.suggestion-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.suggestion-status {
  margin: 6px 0 0;
  color: var(--text-dim);
  font-size: 11px;
}
</style>
