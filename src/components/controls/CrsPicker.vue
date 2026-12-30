<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed, watch, useId, onBeforeUnmount } from 'vue'
import {
  CRS_CATALOG,
  crsInfo,
  ensureProjection,
  crsTransformProblem,
  crsDatumFallback,
  crsFallbackGrid,
  crsGridsInUse,
  crsAxisReason,
} from '../../core/crs.js'
import { datumGridTick, loadDatumGridFile } from '../../composables/useDatumGrids.js'
import { showToast } from '../../composables/useToasts.js'
import { loadCrsRegistry, searchCrsRecords } from '../../core/crsRegistry.js'
import { t, tx, txError } from '../../composables/useI18n.js'

const props = defineProps({
  modelValue: { type: String, default: 'EPSG:4326' },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const listboxId = `crs-results-${useId()}`

// A preset without a world extent is described as common (`common`, worded where it shows).
const presets = CRS_CATALOG.map((c) => ({ ...c, area: '', common: !c.worldExtent }))
const registry = ref([])
const selectedLabel = ref(labelFor(props.modelValue))
const query = ref(selectedLabel.value)
const open = ref(false)
const loading = ref(false)
const applying = ref(false)
const error = ref('')
const activeIndex = ref(-1)
// A CRS refused for want of its grid file: { record, grid }, offered a Load grid file….
const missingGrid = ref(null)
// The chosen CRS's datum shift: the grid a Helmert shift stands in for, or the grids it
// uses. Read once the code is defined in this session (a project's CRS may not be yet).
const definedTick = ref(0)
watch(
  () => props.modelValue,
  (code) =>
    ensureProjection(code)
      .catch(() => {})
      .finally(() => definedTick.value++),
  { immediate: true },
)
const gridState = computed(() => {
  void datumGridTick.value
  void definedTick.value
  return { fallback: crsFallbackGrid(props.modelValue), inUse: crsGridsInUse(props.modelValue) }
})
const loadingGrid = ref(false)
// Load the grid file `grid` names; then choose the CRS it was missing for, if any.
async function loadGrid(grid, retry = null) {
  loadingGrid.value = true
  try {
    const codes = await loadDatumGridFile(grid)
    if (codes == null) return
    missingGrid.value = null
    error.value = ''
    showToast(t('crs.grid.loaded', { grid, codes: codes.length ? codes.join(', ') : 'none' }), { ms: 6000 })
    if (retry) await choose(retry)
  } catch (err) {
    error.value = txError(err) || String(err)
  } finally {
    loadingGrid.value = false
  }
}

// The result list is teleported to <body> and positioned `fixed` against the
// input: hosts like ModalShell scroll their body (overflow clips an absolute
// list) and may sit in a transformed ancestor (which re-roots `fixed`).
const comboboxEl = ref(null)
const inputEl = ref(null)
const resultsEl = ref(null)
const listStyle = ref({})
const LIST_MAX_HEIGHT = 310

function placeList() {
  const rect = comboboxEl.value?.getBoundingClientRect()
  if (!rect) return
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const flip = below < Math.min(LIST_MAX_HEIGHT, 160) && above > below
  listStyle.value = {
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    maxHeight: `${Math.min(LIST_MAX_HEIGHT, (flip ? above : below) - 4)}px`,
    ...(flip ? { bottom: `${window.innerHeight - rect.top + 4}px` } : { top: `${rect.bottom + 4}px` }),
  }
}

function trackPlacement(on) {
  const method = on ? 'addEventListener' : 'removeEventListener'
  window[method]('scroll', placeList, true)
  window[method]('resize', placeList)
}

watch(open, (isOpen) => {
  if (isOpen) placeList()
  trackPlacement(isOpen)
})
onBeforeUnmount(() => trackPlacement(false))

// The name comes from the presets, the loaded EPSG index, or a definition this
// session already resolved (crsInfo falls back to the bare code).
function labelFor(code) {
  const known = [...presets, ...registry.value].find((c) => c.code === code)
  const name = known?.name ?? crsInfo(code).name
  return name && name !== code ? `${code} — ${name}` : code
}

const numericCode = computed(() => {
  const value = query.value.trim().replace(/^EPSG\s*:\s*/i, '')
  return /^\d+$/.test(value) ? `EPSG:${value}` : ''
})

const results = computed(() => {
  const source = registry.value.length ? registry.value : presets
  const found = searchCrsRecords(source, query.value === selectedLabel.value ? '' : query.value)
  if (numericCode.value && !found.some((c) => c.code === numericCode.value)) {
    found.unshift({
      code: numericCode.value,
      name: t('crs.resolve.name'),
      area: t('crs.resolve.area'),
    })
  }
  return found.slice(0, 12)
})

watch(
  () => props.modelValue,
  (value) => {
    selectedLabel.value = labelFor(value)
    if (!open.value) query.value = selectedLabel.value
    nameFromRegistry()
  },
  { immediate: true },
)

// A code outside the presets would otherwise show bare ("EPSG:6341") until the
// field is focused; load the index for its name only then.
function nameFromRegistry() {
  if (selectedLabel.value === props.modelValue && /^EPSG:\d+$/.test(props.modelValue)) ensureRegistry()
}

async function ensureRegistry() {
  if (registry.value.length || loading.value) return
  loading.value = true
  try {
    registry.value = await loadCrsRegistry()
    selectedLabel.value = labelFor(props.modelValue)
    if (!open.value || query.value === props.modelValue) query.value = selectedLabel.value
  } catch (err) {
    error.value = (err && txError(err)) || t('crs.registryFailed')
  } finally {
    loading.value = false
  }
}

function onFocus(event) {
  open.value = true
  activeIndex.value = -1
  event.target.select()
  ensureRegistry()
}

function onInput(event) {
  query.value = event.target.value
  error.value = ''
  open.value = true
  activeIndex.value = 0
  ensureRegistry()
}

async function choose(record) {
  applying.value = true
  error.value = t('crs.validating')
  missingGrid.value = null
  try {
    await ensureProjection(record.code, record.def ? record : null)
    // A definition that needs a grid-shift file transforms to nothing: refuse it here,
    // before GCPs, poses or photo positions turn into NaN.
    const problem = crsTransformProblem(record.code)
    if (problem) {
      if (problem.grid) missingGrid.value = { record, grid: problem.grid }
      throw new Error(t('crs.gridShift', { code: record.code, grid: problem.grid || 'none' }))
    }
    // Axes west/south (Lo zones, S-JTSK Krovak): computed as east/north, they would mirror
    // every coordinate a GIS reads or writes.
    const axisReason = crsAxisReason(record.code)
    if (axisReason) throw new Error(tx(axisReason))
    // Show the current value until the parent takes the new one (the modelValue
    // watch relabels): it may ask first, and a cancel must not leave the field
    // naming a CRS the project does not have.
    error.value = ''
    // A grid shift stood in for by the EPSG Helmert transformation: usable, metre-level.
    const fallback = crsDatumFallback(record.code)
    if (fallback)
      showToast(t('crs.fallback', { code: record.code, datum: fallback }), {
        detail: t('crs.fallbackDetail'),
        ms: 9000,
      })
    open.value = false
    query.value = selectedLabel.value
    // Done with the field: a confirm dialog would hand focus back here on close,
    // and focusing reopens the list.
    inputEl.value?.blur()
    emit('update:modelValue', record.code)
  } catch (err) {
    error.value = (err && txError(err)) || t('crs.unresolved', { code: record.code })
  } finally {
    applying.value = false
  }
}

function onKeydown(event) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    open.value = true
    activeIndex.value = Math.min(activeIndex.value + 1, results.value.length - 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = Math.max(activeIndex.value - 1, 0)
  } else if (event.key === 'Enter' && open.value && results.value.length) {
    event.preventDefault()
    choose(results.value[Math.max(0, activeIndex.value)])
  } else if (event.key === 'Escape') {
    // An open list consumes Escape; a closed one lets it close the dialog.
    if (open.value) event.stopPropagation()
    open.value = false
    query.value = selectedLabel.value
  }
}

function onFocusout(event) {
  if (event.currentTarget.contains(event.relatedTarget) || resultsEl.value?.contains(event.relatedTarget)) return
  open.value = false
  query.value = selectedLabel.value
}
</script>

<template>
  <div class="crs-picker" :class="{ disabled }" @focusout="onFocusout">
    <div ref="comboboxEl" class="crs-combobox">
      <span class="search-icon" aria-hidden="true">⌕</span>
      <input
        ref="inputEl"
        class="crs-input"
        role="combobox"
        :aria-label="t('crs.aria')"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="listboxId"
        :aria-activedescendant="activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined"
        :value="query"
        :disabled="disabled || applying"
        :title="applying ? t('crs.applying') : ($attrs.title ?? null)"
        :placeholder="t('crs.placeholder')"
        autocomplete="off"
        spellcheck="false"
        @focus="onFocus"
        @input="onInput"
        @keydown="onKeydown"
      />
      <span v-if="loading || applying" class="crs-spinner busy-motion" aria-hidden="true"></span>

      <Teleport to="body">
        <!-- data-modal-exempt: teleported out of its dialog, so the modal focus trap
           (utils/modalFocus.js) would otherwise make the list inert and unclickable. -->
        <div
          v-if="open && !disabled"
          ref="resultsEl"
          :id="listboxId"
          class="crs-results"
          role="listbox"
          :style="listStyle"
          data-modal-exempt
          @mousedown.prevent
        >
          <button
            v-for="(record, index) in results"
            :id="`${listboxId}-option-${index}`"
            :key="record.code"
            type="button"
            role="option"
            class="crs-option"
            :class="{ active: index === activeIndex, selected: record.code === modelValue }"
            :aria-selected="record.code === modelValue"
            @mousedown.prevent="choose(record)"
            @mouseenter="activeIndex = index"
          >
            <span class="option-main">
              <strong>{{ record.code }}</strong>
              <span>{{ record.name }}</span>
            </span>
            <span v-if="record.area || record.common || record.unit" class="option-meta">
              {{ [record.common ? t('crs.common') : record.area, record.unit].filter(Boolean).join(' · ') }}
            </span>
          </button>
          <p v-if="!results.length && !loading" class="crs-empty">
            {{ t('crs.noMatch') }}
          </p>
          <p v-if="loading" class="crs-empty">{{ t('crs.loading') }}</p>
        </div>
      </Teleport>
    </div>

    <p class="crs-hint">{{ t('crs.hint') }}</p>
    <p v-if="error" class="crs-error" aria-live="polite">{{ error }}</p>
    <!-- A datum grid: the one a refused CRS needs, or the chosen CRS's stand-in. -->
    <p v-if="missingGrid || (!error && gridState.fallback)" class="crs-grid">
      <span v-if="!missingGrid">{{ t('crs.grid.standIn', { grid: gridState.fallback }) }}</span>
      <button
        type="button"
        class="btn"
        :disabled="disabled || loadingGrid"
        :title="
          disabled ? ($attrs.title ?? t('crs.applying')) : loadingGrid ? t('crs.grid.reading') : t('crs.grid.loadTip')
        "
        @click="loadGrid(missingGrid?.grid ?? gridState.fallback, missingGrid?.record ?? null)"
      >
        {{ t('crs.grid.load') }}
      </button>
    </p>
    <p v-else-if="!error && gridState.inUse.length" class="crs-hint">
      {{ t('crs.grid.inUse', { grid: gridState.inUse.join(', ') }) }}
    </p>
  </div>
</template>

<style scoped>
.crs-picker {
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 100%;
}

.crs-picker.disabled {
  opacity: 0.5;
}
.crs-combobox {
  position: relative;
}

.crs-input {
  width: 100%;
  box-sizing: border-box;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 8px 32px 8px 31px;
  outline: none;
}

.crs-input:focus {
  border-color: var(--accent);
}
.crs-input:disabled {
  cursor: not-allowed;
}

.search-icon {
  position: absolute;
  z-index: 1;
  left: 10px;
  top: 7px;
  color: var(--text-dim);
  font-size: 16px;
  pointer-events: none;
}

.crs-spinner {
  position: absolute;
  right: 11px;
  top: 10px;
  width: 12px;
  height: 12px;
  border: 2px solid var(--panel-border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: crs-spin 0.7s linear infinite;
}

@keyframes crs-spin {
  to {
    transform: rotate(360deg);
  }
}

.crs-results {
  position: fixed;
  z-index: 1000;
  box-sizing: border-box;
  overflow-y: auto;
  background: var(--panel-bg, var(--bg));
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 28%);
  padding: 4px;
}

.crs-option {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.crs-option:hover,
.crs-option.active {
  background: var(--hover-bg);
}
.crs-option.selected {
  box-shadow: inset 2px 0 var(--accent);
}

.option-main {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
}

.option-main strong {
  flex: 0 0 auto;
  color: var(--accent);
  font-size: 11px;
}

.option-meta {
  overflow: hidden;
  color: var(--text-dim);
  font-size: 10px;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.crs-hint,
.crs-error,
.crs-empty {
  margin: 0;
  font-size: 11px;
}

.crs-hint {
  color: var(--text-dim);
}
.crs-error {
  color: #e06c6c;
}
.crs-grid {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-dim);
}
.crs-grid .btn {
  padding: 3px 8px;
  font-size: 11px;
}
.crs-empty {
  padding: 10px 8px;
  color: var(--text-dim);
}
</style>
