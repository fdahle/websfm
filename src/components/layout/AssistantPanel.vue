<script setup>
// The assistant's chat (Other ▸ Panels ▸ Assistant), docked at the right of the
// workspace. It answers from the log, the project summary and the help, and shows each
// look-up as a line, so the user sees what was sent (composables/useAssistant.js). Off,
// or on but not set up (no key, model or server), it says what is missing and where.
// App gives it its width (the handle on its left edge).
import { computed, nextTick, ref, watch } from 'vue'
import { useAssistant } from '../../composables/useAssistant.js'
import { useI18n } from '../../composables/useI18n.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useGuideStore } from '../../stores/useGuideStore.js'
import { useGlossaryStore } from '../../stores/useGlossaryStore.js'
import { answerHtml } from '../../core/assistant/answerMarkdown.js'
import { assistantModel } from '../../core/assistant/providers/index.js'
import I18nText from '../I18nText.vue'
import Icon from '../Icon.vue'
import ExperimentalBadge from './ExperimentalBadge.vue'

const { t, tx } = useI18n()
const assistant = useAssistant()
const { items, busy, ready, enabled, open } = assistant
const modals = useModalsStore()
const guideStore = useGuideStore()
const glossaryStore = useGlossaryStore()

const draft = ref('')
const scroller = ref(null)
const modelLabel = computed(() => assistantModel(assistant.provider.value, assistant.model.value)?.label ?? '')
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
      <span v-if="ready" class="model" :title="modelLabel">{{ modelLabel }}</span>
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
        <I18nText
          :k="`assistant.panel.need.${assistant.setupNeed.value}`"
          :params="{ provider: assistant.provider.value.label }"
        />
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
            <template v-for="(part, j) in item.parts" :key="j">
              <p v-if="part.type === 'tool'" class="tool" :class="{ failed: part.isError }">{{ tx(part.label) }}</p>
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
          <span class="disclaimer">{{ t('assistant.panel.disclaimer') }}</span>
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
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--panel-border);
}
.title {
  font-weight: 600;
}
.model {
  overflow: hidden;
  color: var(--text-dim);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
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
  flex: 1;
  color: var(--text-dim);
  font-size: 11px;
  line-height: 1.35;
}
</style>
