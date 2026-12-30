<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import Icon from '../Icon.vue'
import { useI18n } from '../../composables/useI18n.js'

// The search field at the right of the ribbon's tabs: type part of a command's name, its
// place or its tip, and pick it from the list to run it. Ribbon.vue does the finding
// (core/help/ribbonSearch.js) and the gating: `find(query)` gives
// [{ id, label, path, icon, reason }], a non-empty reason greying the row as its button
// is greyed. A pick goes back as `pick` with the row; Ribbon brings its tab to the front
// and runs it unless it has a reason.
//
// The list is teleported to <body>, as RibbonMenu's is: the ribbon would clip it.
const props = defineProps({
  find: { type: Function, required: true },
})
const emit = defineEmits(['pick'])
const { t } = useI18n()

const query = ref('')
const open = ref(false)
const active = ref(0)
const input = ref(null)
const listEl = ref(null)
const pos = ref({ left: 0, top: 0 })
const LIST_WIDTH = 340

const results = computed(() => (open.value ? props.find(query.value) : []))
watch(results, () => (active.value = 0))

function place() {
  const r = input.value.getBoundingClientRect()
  const left = Math.max(8, Math.min(r.right - LIST_WIDTH, window.innerWidth - LIST_WIDTH - 8))
  pos.value = { left, top: r.bottom + 4 }
}
function show() {
  if (!query.value.trim()) return
  place()
  open.value = true
}
function hide() {
  open.value = false
}
function onInput() {
  if (query.value.trim()) show()
  else hide()
}
function pick(row) {
  if (!row) return
  hide()
  query.value = ''
  input.value?.blur()
  emit('pick', row)
}
function move(by) {
  const n = results.value.length
  if (!n) return
  active.value = (active.value + by + n) % n
  nextTick(() => listEl.value?.querySelector('.rs-row.current')?.scrollIntoView({ block: 'nearest' }))
}
function onKey(e) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!open.value) show()
    else move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    pick(results.value[active.value])
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    if (open.value) hide()
    else {
      query.value = ''
      input.value?.blur()
    }
  }
}
window.addEventListener('resize', hide)
onBeforeUnmount(() => window.removeEventListener('resize', hide))

const optionId = (i) => `ribbon-search-${i}`
</script>

<template>
  <div class="rs">
    <Icon name="search" class="rs-glass" />
    <input
      ref="input"
      v-model="query"
      class="rs-input"
      type="search"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      :placeholder="t('ribbon.ui.search.placeholder')"
      :aria-label="t('ribbon.ui.search.label')"
      :title="t('ribbon.ui.search.label')"
      aria-controls="ribbon-search-list"
      :aria-expanded="open"
      :aria-activedescendant="open && results.length ? optionId(active) : undefined"
      @input="onInput"
      @focus="show"
      @blur="hide"
      @keydown="onKey"
    />
  </div>
  <Teleport to="body">
    <div
      v-if="open"
      id="ribbon-search-list"
      ref="listEl"
      class="rs-list"
      role="listbox"
      :aria-label="t('ribbon.ui.search.label')"
      :style="{ left: pos.left + 'px', top: pos.top + 'px', width: LIST_WIDTH + 'px' }"
    >
      <div
        v-for="(row, i) in results"
        :id="optionId(i)"
        :key="row.id"
        class="rs-row"
        :class="{ current: i === active, disabled: !!row.reason }"
        role="option"
        :aria-selected="i === active"
        :aria-disabled="!!row.reason"
        :title="row.reason || null"
        @mousedown.prevent
        @mouseenter="active = i"
        @click="pick(row)"
      >
        <Icon :name="row.icon" class="rs-icon" />
        <span class="rs-text">
          <span class="rs-label">{{ row.label }}</span>
          <span class="rs-path">{{ row.path }}</span>
          <span v-if="row.reason" class="rs-reason">{{ row.reason }}</span>
        </span>
      </div>
      <div v-if="!results.length" class="rs-none">{{ t('ribbon.ui.search.none', { query: query.trim() }) }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.rs {
  position: relative;
  display: flex;
  align-items: center;
}
.rs-glass {
  position: absolute;
  left: 7px;
  width: 12px;
  height: 12px;
  color: var(--text-dim);
  pointer-events: none;
}
.rs-input {
  width: 190px;
  height: 22px;
  box-sizing: border-box;
  padding: 0 8px 0 24px;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  user-select: text;
}
.rs-input::placeholder {
  color: var(--text-dim);
}
.rs-input:focus {
  outline: none;
  border-color: var(--accent);
}
.rs-list {
  position: fixed;
  z-index: 1000;
  max-height: min(420px, calc(100vh - 120px));
  overflow-y: auto;
  padding: 4px;
  background: var(--panel);
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  user-select: none;
}
.rs-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 4px;
  color: var(--text);
  cursor: pointer;
}
.rs-row.current {
  background: var(--hover-bg);
}
.rs-row.disabled {
  cursor: default;
}
.rs-row.disabled .rs-icon,
.rs-row.disabled .rs-label {
  opacity: 0.45;
}
.rs-icon {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  margin-top: 1px;
}
.rs-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.rs-label {
  font-size: 12px;
}
.rs-path {
  font-size: 11px;
  color: var(--text-dim);
}
.rs-reason {
  font-size: 11px;
  font-style: italic;
  color: var(--text-dim);
}
.rs-none {
  padding: 6px 8px;
  font-size: 12px;
  color: var(--text-dim);
}
</style>
