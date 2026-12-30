<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The dialog header's Suggest… (beside Presets ▾), there only while the assistant is on:
// asks the assistant which settings suit this project for this dialog, and shows its
// answer in a box under the header, since a dialog covers the chat: what it read, why,
// and the suggested changes to apply or discard (AssistantSuggestionCard). The same
// exchange is in the chat, to go on with after the dialog closes.
import { computed, onBeforeUnmount, ref } from 'vue'
import { useAssistant } from '../../../composables/useAssistant.js'
import { getGuideDoc } from '../../../core/help/guide.js'
import { answerHtml } from '../../../core/assistant/answerMarkdown.js'
import { t, tx } from '../../../composables/useI18n.js'
import AssistantSuggestionCard from '../../layout/AssistantSuggestionCard.vue'

// `op`: the dialog's id (its guide article's), as useDialogSettings names it.
const props = defineProps({ op: { type: String, required: true } })
const assistant = useAssistant()
const title = computed(() => getGuideDoc(props.op)?.title ?? props.op)
// This dialog's last request: its answer in the chat.
const item = computed(() => assistant.suggestionItems.value[props.op] ?? null)
const running = computed(() => item.value?.status === 'streaming')

const reason = computed(() => {
  if (!assistant.ready.value) return t('assistant.suggest.needSetup')
  if (assistant.busy.value && !running.value) return t('assistant.suggest.busy')
  return ''
})

const open = ref(false)
const root = ref(null)
// The first click asks; later ones open and close the box (Ask again asks anew).
function onButton() {
  if (!item.value) {
    assistant.suggest(props.op, title.value)
    open.value = true
  } else open.value = !open.value
}
function again() {
  assistant.suggest(props.op, title.value)
}
function onDoc(e) {
  if (open.value && root.value && !root.value.contains(e.target)) open.value = false
}
document.addEventListener('pointerdown', onDoc, true)
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDoc, true))
// Escape closes the box; with it closed it goes on to close the dialog.
function onEscape(e) {
  if (!open.value) return
  e.stopPropagation()
  open.value = false
}
</script>

<template>
  <div v-if="assistant.enabled.value" ref="root" class="suggest" @keydown.esc="onEscape">
    <button
      class="suggest-button"
      type="button"
      :aria-expanded="open"
      :disabled="!!reason"
      :title="reason || t('assistant.suggest.buttonTitle')"
      @click="onButton"
    >
      {{ t('assistant.suggest.button') }}
    </button>
    <div v-if="open && item" class="suggest-box">
      <span class="suggest-who">{{ item.by }}</span>
      <template v-for="(p, j) in item.parts" :key="j">
        <p v-if="p.type === 'tool'" class="suggest-tool" :class="{ failed: p.isError }">{{ tx(p.label) }}</p>
        <AssistantSuggestionCard v-else-if="p.type === 'suggestion'" :part="p" />
        <!-- answerHtml lets no markup of the answer through (core/assistant/answerMarkdown.js). -->
        <div v-else-if="p.type === 'text'" class="suggest-text" v-html="answerHtml(p.text)" />
      </template>
      <p v-if="running && !item.parts.some((p) => p.type === 'text')" class="suggest-note">
        {{ t('assistant.panel.thinking') }}
      </p>
      <p v-if="item.note" class="suggest-note">{{ tx(item.note) }}</p>
      <p v-if="item.error" class="suggest-error">{{ tx(item.error) }}</p>
      <div class="suggest-foot">
        <span class="suggest-note">{{ t('assistant.suggest.inChat') }}</span>
        <button
          v-if="!running"
          class="btn"
          :disabled="!!reason"
          :title="reason || t('assistant.suggest.againTitle')"
          @click="again"
        >
          {{ t('assistant.suggest.again') }}
        </button>
        <button v-else class="btn" :title="t('assistant.panel.stopTitle')" @click="assistant.stop()">
          {{ t('assistant.panel.stop') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.suggest {
  position: relative;
}
.suggest-button {
  padding: 3px 8px;
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text-dim);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.suggest-button:hover:not(:disabled) {
  color: var(--text);
  border-color: var(--accent);
}
.suggest-button:disabled {
  opacity: 0.5;
  cursor: default;
}
.suggest-box {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  width: min(440px, 80vw);
  max-height: 60vh;
  overflow-y: auto;
  padding: 10px 12px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  background: var(--panel);
  color: var(--text);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  font-size: 12px;
  line-height: 1.45;
  text-align: left;
}
.suggest-who {
  display: block;
  margin-bottom: 4px;
  color: var(--text-dim);
  font-size: 11px;
}
.suggest-tool {
  margin: 0 0 4px;
  color: var(--text-dim);
  font-size: 11px;
}
.suggest-tool::before {
  content: '↳ ';
}
.suggest-tool.failed {
  color: var(--danger);
}
.suggest-text :deep(p) {
  margin: 4px 0;
}
.suggest-note {
  margin: 4px 0;
  color: var(--text-dim);
  font-style: italic;
}
.suggest-error {
  margin: 4px 0;
  color: var(--danger);
}
.suggest-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.suggest-foot .suggest-note {
  flex: 1;
  font-size: 11px;
}
</style>
