<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
// The assistant's chat (Other ▸ Panels ▸ Assistant), docked at the right of the
// workspace. It answers from the log, the project summary and the help, and shows each
// look-up as a line, so the user sees what was sent (composables/useAssistant.js). A
// command it proposes is a card the user runs or dismisses. The
// picker beside Send chooses the model, among those of every provider with a key; a change applies to
// the next question, and the conversation goes on. Off, or on but not set up (no key or
// no model), it says what is missing and where.
// App gives it its width (the handle on its left edge).
import { computed, nextTick, ref, watch } from 'vue'
import { useAssistant, choiceLabel, providerLabel } from '../../composables/useAssistant.js'
import { useI18n } from '../../composables/useI18n.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useGuideStore } from '../../stores/useGuideStore.js'
import { useGlossaryStore } from '../../stores/useGlossaryStore.js'
import { answerHtml } from '../../core/assistant/answerMarkdown.js'
import I18nText from '../I18nText.vue'
import Icon from '../Icon.vue'
import ExperimentalBadge from './ExperimentalBadge.vue'
import AssistantSuggestionCard from './AssistantSuggestionCard.vue'

const { t, tx } = useI18n()
const assistant = useAssistant()
const { items, busy, ready, enabled, open } = assistant
const modals = useModalsStore()
const guideStore = useGuideStore()
const glossaryStore = useGlossaryStore()

const draft = ref('')
const scroller = ref(null)
// The picker's options, grouped by provider; an option's value is its place in the list.
const groups = computed(() => {
  const out = []
  assistant.choices.value.forEach((c, i) => {
    let g = out[out.length - 1]
    if (g?.provider !== c.provider) out.push((g = { provider: c.provider, options: [] }))
    g.options.push({ i, c })
  })
  return out
})
const chosenIndex = computed(() => assistant.choices.value.indexOf(assistant.choice.value))
function pick(i) {
  const c = assistant.choices.value[Number(i)]
  if (c) assistant.setChoice(c.provider.id, c.model.id)
}
const SUGGESTIONS = ['lastRun', 'warnings', 'settings']

function send(text = draft.value) {
  if (!text.trim() || busy.value) return
  assistant.ask(text)
  draft.value = ''
}
// Enter sends, Shift+Enter is a new line: how a chat's field behaves, not a shortcut.
function onKey(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}
function close() {
  open.value = false
}
function openSettings() {
  modals.settingsTab = 'assistant'
  modals.settingsOpen = true
}
// Links in an answer to the help open it, as in the help dialogs (answerMarkdown.js).
function onAnswerClick(e) {
  const a = e.target.closest?.('a')
  if (!a) return
  if (a.dataset.guideId) {
    e.preventDefault()
    guideStore.openOp(a.dataset.guideId)
  } else if (a.dataset.helpId) {
    e.preventDefault()
    glossaryStore.openTerm(a.dataset.helpId)
  }
}

// Follow the answer as it streams, unless the user scrolled up to read.
const atBottom = ref(true)
function onScroll() {
  const el = scroller.value
  if (el) atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40
}
watch(
  items,
  () => {
    if (!atBottom.value) return
    nextTick(() => {
      const el = scroller.value
      if (el) el.scrollTop = el.scrollHeight
    })
  },
  { deep: true },
)

const sendReason = computed(() => (busy.value ? '' : draft.value.trim() ? '' : t('assistant.panel.sendNeedsText')))
</script>

<template>
  <aside class="assistant" :aria-label="t('assistant.title')">
    <header class="head">
      <span class="title">{{ t('assistant.title') }}</span>
      <ExperimentalBadge id="assistant" />
      <span class="spacer" />
      <button
        v-if="ready"
        class="head-btn"
        :disabled="!items.length"
        :title="items.length ? t('assistant.panel.newChatTitle') : t('assistant.panel.newChatEmpty')"
        @click="assistant.clearChat()"
      >
        {{ t('assistant.panel.newChat') }}
      </button>
      <button
        class="head-btn icon"
        :title="t('assistant.panel.close')"
        :aria-label="t('assistant.panel.close')"
        @click="close"
      >
        <Icon name="x" />
      </button>
    </header>

    <div v-if="!ready" class="setup">
      <template v-if="!enabled">
        <p class="setup-title">{{ t('assistant.panel.off.title') }}</p>
        <p><I18nText k="assistant.panel.off.body" /></p>
      </template>
      <p v-else>
        <I18nText :k="`assistant.panel.need.${assistant.setupNeed.value}`" />
      </p>
      <button class="btn btn-primary" @click="openSettings">{{ t('assistant.panel.off.open') }}</button>
    </div>

    <template v-else>
      <div ref="scroller" class="chat" @scroll="onScroll" @click="onAnswerClick">
        <div v-if="!items.length" class="empty">
          <p>{{ t('assistant.panel.empty') }}</p>
          <button
            v-for="s in SUGGESTIONS"
            :key="s"
            class="suggestion"
            @click="send(t(`assistant.panel.suggestion.${s}`))"
          >
            {{ t(`assistant.panel.suggestion.${s}`) }}
          </button>
        </div>
        <template v-for="(item, i) in items" :key="i">
          <p v-if="item.role === 'notice'" class="notice">{{ tx(item.text) }}</p>
          <div v-else-if="item.role === 'user'" class="msg user">
            <span class="who">{{ t('assistant.panel.you') }}</span>
            <p class="user-text">{{ item.text }}</p>
          </div>
          <div v-else class="msg answer">
            <span class="who">{{ item.by }}</span>
            <template v-for="(part, j) in item.parts" :key="j">
              <p v-if="part.type === 'tool'" class="tool" :class="{ failed: part.isError }">{{ tx(part.label) }}</p>
              <AssistantSuggestionCard v-else-if="part.type === 'suggestion'" :part="part" />
              <!-- A proposed command: it runs only when the user clicks Run, as a typed line. -->
              <div v-else-if="part.type === 'proposal'" class="proposal" :class="part.status">
                <span class="proposal-head">{{ t('assistant.proposal.title') }}</span>
                <code class="proposal-command">{{ part.command }}</code>
                <p v-if="part.reason" class="proposal-reason">{{ part.reason }}</p>
                <div v-if="part.status === 'pending'" class="proposal-actions">
                  <button
                    class="btn btn-primary"
                    :title="t('assistant.proposal.runTitle')"
                    @click="assistant.runProposal(part)"
                  >
                    {{ t('assistant.proposal.run') }}
                  </button>
                  <button
                    class="btn"
                    :title="t('assistant.proposal.dismissTitle')"
                    @click="assistant.dismissProposal(part)"
                  >
                    {{ t('assistant.proposal.dismiss') }}
                  </button>
                </div>
                <p v-else class="proposal-status">{{ t(`assistant.proposal.${part.status}`, part.result ?? {}) }}</p>
              </div>
              <!-- answerHtml lets no markup of the answer through (core/assistant/answerMarkdown.js). -->
              <div v-else class="answer-text" v-html="answerHtml(part.text)" />
            </template>
            <p v-if="item.status === 'streaming' && !item.parts.some((p) => p.type === 'text')" class="thinking">
              {{ t('assistant.panel.thinking') }}
            </p>
            <p v-if="item.note" class="note">{{ tx(item.note) }}</p>
            <p v-if="item.status === 'stopped'" class="note">{{ t('assistant.panel.stopped') }}</p>
            <p v-if="item.error" class="error">{{ tx(item.error) }}</p>
            <button
              v-if="item.question && (item.status === 'error' || item.status === 'stopped')"
              class="btn retry"
              :disabled="busy"
              :title="busy ? t('assistant.panel.stopTitle') : t('assistant.panel.retry')"
              @click="assistant.retry(item)"
            >
              {{ t('assistant.panel.retry') }}
            </button>
          </div>
        </template>
      </div>

      <footer class="compose">
        <textarea
          v-model="draft"
          class="field"
          rows="3"
          :placeholder="t('assistant.panel.placeholder')"
          :aria-label="t('assistant.panel.placeholder')"
          @keydown="onKey"
        />
        <div class="compose-row">
          <select
            class="model-select"
            :value="chosenIndex"
            :title="t('assistant.panel.modelTitle', { model: choiceLabel(assistant.choice.value) })"
            :aria-label="t('assistant.panel.model')"
            @change="pick($event.target.value)"
          >
            <optgroup v-for="g in groups" :key="g.provider.id" :label="providerLabel(g.provider)">
              <option v-for="o in g.options" :key="o.i" :value="o.i" :title="o.c.model.desc ? t(o.c.model.desc) : null">
                {{ o.c.model.label }}
              </option>
            </optgroup>
          </select>
          <button v-if="busy" class="btn" :title="t('assistant.panel.stopTitle')" @click="assistant.stop()">
            {{ t('assistant.panel.stop') }}
          </button>
          <button
            v-else
            class="btn btn-primary"
            :disabled="!!sendReason"
            :title="sendReason || t('assistant.panel.sendTitle')"
            @click="send()"
          >
            {{ t('assistant.panel.send') }}
          </button>
        </div>
        <p class="disclaimer">{{ t('assistant.panel.disclaimer') }}</p>
      </footer>
    </template>
  </aside>
</template>

<style scoped>
.assistant {
  display: flex;
  flex-direction: column;
  width: 360px;
  flex: 0 0 360px;
  min-height: 0;
  border-left: 1px solid var(--panel-border);
  background: var(--panel);
  color: var(--text);
  font-size: 13px;
}
.head {
  display: flex;
  align-items: center;
  gap: 6px;
  /* As tall as the workspace's tab bar beside it, so their borders line up. */
  box-sizing: border-box;
  flex-shrink: 0;
  height: var(--workspace-bar-height);
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--panel-border);
}
.title {
  /* As the workspace tabs' captions (3D, Map …) it sits beside. */
  font-weight: 400;
}
.model-select {
  flex: 0 1 auto;
  min-width: 0;
  margin-right: auto;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: none;
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  text-overflow: ellipsis;
  cursor: pointer;
}
.model-select:hover,
.model-select:focus-visible {
  border-color: var(--panel-border);
  color: var(--text);
}
.model-select option,
.model-select optgroup {
  background: var(--panel);
  color: var(--text);
}
.spacer {
  flex: 1;
  min-width: 0;
}
.head-btn {
  flex-shrink: 0;
  white-space: nowrap;
  background: none;
  border: 1px solid transparent;
  border-radius: 4px;
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  padding: 2px 6px;
  cursor: pointer;
}
.head-btn:hover:not(:disabled) {
  background: var(--hover-bg);
  color: var(--text);
}
.head-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.head-btn.icon {
  width: 24px;
  height: 24px;
  padding: 3px;
}
.setup {
  padding: 16px;
  line-height: 1.5;
}
.setup-title {
  font-weight: 600;
}
.setup > .btn {
  margin-top: 12px;
}
.chat {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px;
}
.empty {
  color: var(--text-dim);
  line-height: 1.5;
}
.suggestion {
  display: block;
  width: 100%;
  margin-top: 6px;
  padding: 6px 10px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.suggestion:hover {
  background: var(--hover-bg);
}
.msg {
  margin-bottom: 14px;
}
.who {
  color: var(--text-dim);
  font-size: 11px;
}
.user-text {
  margin: 2px 0 0;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--hover-bg);
  white-space: pre-wrap;
}
.answer-text {
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.answer-text :deep(p) {
  margin: 0 0 8px;
}
.answer-text :deep(ul),
.answer-text :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}
.answer-text :deep(code) {
  font-size: 12px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--hover-bg);
}
.answer-text :deep(pre) {
  overflow-x: auto;
  padding: 6px 8px;
  border-radius: 4px;
  background: var(--hover-bg);
}
.answer-text :deep(a) {
  color: var(--accent-hover);
}
.tool {
  margin: 0 0 6px;
  color: var(--text-dim);
  font-size: 11px;
}
.tool::before {
  content: '↳ ';
}
.tool.failed {
  color: var(--danger);
}
.thinking,
.note,
.notice {
  margin: 4px 0;
  color: var(--text-dim);
  font-style: italic;
}
.error {
  margin: 4px 0;
  color: var(--danger);
}
.retry {
  margin-top: 4px;
}
.proposal {
  margin: 6px 0;
  padding: 8px 10px;
  border: 1px solid var(--panel-border);
  border-left: 3px solid var(--accent);
  border-radius: 4px;
}
.proposal.dismissed {
  border-left-color: var(--panel-border);
  opacity: 0.7;
}
.proposal-head {
  display: block;
  color: var(--text-dim);
  font-size: 11px;
}
.proposal-command {
  display: block;
  margin: 4px 0;
  font-family: 'Consolas', 'Menlo', 'Monaco', monospace;
  font-size: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.proposal-reason {
  margin: 4px 0 0;
}
.proposal-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.proposal-status {
  margin: 6px 0 0;
  color: var(--text-dim);
  font-size: 11px;
}
.compose {
  padding: 8px 12px 10px;
  border-top: 1px solid var(--panel-border);
}
.field {
  box-sizing: border-box;
  width: 100%;
  resize: vertical;
  padding: 6px 8px;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  background: var(--bg);
  color: var(--text);
  font: inherit;
}
.compose-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.disclaimer {
  margin: 6px 0 0;
  color: var(--text-dim);
  font-size: 11px;
  line-height: 1.35;
}
</style>
