<script setup>
import { ref, computed, watch, useId, onBeforeUnmount } from 'vue'
import {
  CRS_CATALOG,
  crsInfo,
  ensureProjection,
  crsTransformProblem,
  crsDatumFallback,
  crsAxisReason,
} from '../../core/crs.js'
import { showToast } from '../../composables/useToasts.js'
import { loadCrsRegistry, searchCrsRecords } from '../../core/crsRegistry.js'

const props = defineProps({
  modelValue: { type: String, default: 'EPSG:4326' },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const listboxId = `crs-results-${useId()}`

const presets = CRS_CATALOG.map((c) => ({ ...c, area: c.worldExtent ? '' : 'Common coordinate reference system' }))
const registry = ref([])
const selectedLabel = ref(labelFor(props.modelValue))
const query = ref(selectedLabel.value)
const open = ref(false)
const loading = ref(false)
const applying = ref(false)
const error = ref('')
const activeIndex = ref(-1)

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
      name: 'Resolve EPSG code',
      area: 'Definition will be looked up when selected',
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
    error.value = err?.message || 'Could not load the EPSG registry'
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
  error.value = 'Validating coordinate system…'
  try {
    await ensureProjection(record.code, record.def ? record : null)
    // A definition that needs a grid-shift file transforms to nothing: refuse it here,
    // before GCPs, poses or photo positions turn into NaN.
    const problem = crsTransformProblem(record.code)
    if (problem)
      throw new Error(
        `${record.code} cannot be used: its datum shift needs ${problem.grid ? `the grid file ${problem.grid}` : 'a grid file'}, ` +
          'which WebSfM does not have, so every coordinate would be lost. Choose the same area in a modern datum ' +
          '(ETRS89, NAD83, GDA2020, NZGD2000) or UTM.',
      )
    // Axes west/south (Lo zones, S-JTSK Krovak): computed as east/north, they would mirror
    // every coordinate a GIS reads or writes.
    const axisReason = crsAxisReason(record.code)
    if (axisReason) throw new Error(axisReason)
    // Show the current value until the parent takes the new one (the modelValue
    // watch relabels): it may ask first, and a cancel must not leave the field
    // naming a CRS the project does not have.
    error.value = ''
    // A grid shift stood in for by the EPSG Helmert transformation: usable, metre-level.
    const fallback = crsDatumFallback(record.code)
    if (fallback)
      showToast(`${record.code}: ${fallback} datum shift approximated`, {
        detail:
          'Its grid-shift file is not available, so the EPSG Helmert transformation stands in: positions converted ' +
          'from or to other datums are good to a few metres. Within this CRS nothing is lost.',
        ms: 9000,
      })
    open.value = false
    query.value = selectedLabel.value
    // Done with the field: a confirm dialog would hand focus back here on close,
    // and focusing reopens the list.
    inputEl.value?.blur()
    emit('update:modelValue', record.code)
  } catch (err) {
    error.value = err?.message || `Could not resolve ${record.code}`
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
        aria-label="Coordinate reference system"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="listboxId"
        :aria-activedescendant="activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined"
        :value="query"
        :disabled="disabled || applying"
        :title="applying ? 'Applying the coordinate system…' : ($attrs.title ?? null)"
        placeholder="Search by EPSG code, name, or area…"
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
            <span v-if="record.area || record.unit" class="option-meta">
              {{ [record.area, record.unit].filter(Boolean).join(' · ') }}
            </span>
          </button>
          <p v-if="!results.length && !loading" class="crs-empty">
            No matching horizontal CRS. You can also enter an EPSG code directly.
          </p>
          <p v-if="loading" class="crs-empty">Loading EPSG coordinate systems…</p>
        </div>
      </Teleport>
    </div>

    <p class="crs-hint">Search by code, CRS name, country, or region.</p>
    <p v-if="error" class="crs-error" aria-live="polite">{{ error }}</p>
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
.crs-empty {
  padding: 10px 8px;
  color: var(--text-dim);
}
</style>
