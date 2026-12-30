<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, shallowRef, computed, watch, onBeforeUnmount } from 'vue'
import ViewerMatch from '../../viewers/ViewerMatch.vue'
import MatchGraph from '../../viewers/MatchGraph.vue'
import ModalShell from '../ui/ModalShell.vue'
import SegmentedControl from '../ui/SegmentedControl.vue'
import { useVirtualList } from '../../../composables/useVirtualList.js'
import { useTableSort, compareRaw } from '../../../composables/useTableSort.js'
import { useImagesStore } from '../../../stores/useImagesStore.js'
import { useMatchesStore } from '../../../stores/useMatchesStore.js'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { useModelFrame } from '../../../composables/useModelFrame.js'
import { cameraCenter } from '../../../core/sfm/geometry.js'
import { useLog } from '../../../composables/useLog.js'
import { useI18n } from '../../../composables/useI18n.js'
import { VERDICT_RANK } from '../../../core/sfm/pairAgreement.js'
import { MATCH_TUNING } from '../../../core/tuning.js'

const props = defineProps({
  matchSummaries: { type: Array, default: () => [] },
  images: { type: Array, default: () => [] },
  matchStore: { type: Map, default: () => new Map() },
  // True once a sparse cloud exists — enables the "Used" column (matches that
  // became tie-points) and dims pairs that contributed nothing to the model.
  hasSparse: { type: Boolean, default: false },
  // UUIDs registered in the sparse model — for colouring nodes in the graph view.
  alignedUuids: { type: Object, default: () => new Set() },
  // pairId → Set("kpA:kpB") of correspondences that became surviving tie-points,
  // built on demand for the selected pair only (core/eval/usedMatches.js). Feeds
  // the preview's aligned/unused (green/red) match colouring.
  usedKeysOf: { type: Function, default: () => new Set() },
  // Imported camera positions keyed by uuid ({ x, y } in project CRS) — enables the
  // graph's geographic layout. Empty when no poses have been imported.
  nodePositions: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['close', 'set-pair-enabled'])

// The sparse model's camera centres seen from above, in the frame View ▸ Map ▸ Model
// Frame shows, keyed by image uuid: the graph's Model layout (which turns them to the
// camera positions where the photos have any).
const recon = useReconstructionStore()
const modelFrame = useModelFrame()
const modelPositions = computed(() => {
  const frame = modelFrame.value?.frame
  const cameras = recon.mainSparseCloud?.cameras
  if (!frame || !cameras) return {}
  const out = {}
  for (const [uuid, cam] of cameras) {
    const [x, y] = frame.fromSfm(cameraCenter(cam))
    if (Number.isFinite(x) && Number.isFinite(y)) out[uuid] = { x, y }
  }
  return out
})
const { t } = useI18n()

// List ⇄ Graph toggle.
const viewMode = ref('list') // 'list' | 'graph'

// Flip a pair's exclusion from reconstruction. Emits the target state (not a toggle
// verb) so the parent action is idempotent.
function togglePair(pairId) {
  const s = props.matchSummaries.find((m) => m.pairId === pairId)
  emit('set-pair-enabled', pairId, s?.enabled === false)
}

function trimExt(name) {
  return name.replace(/\.[^.]+$/, '')
}

const selectedPairId = ref(null)

// The main model's check of each pair (core/sfm/pairAgreement.js pairCheckVerdicts, on
// the summary as `check`): absent on a model solved before the check, or imported.
const hasCheck = computed(() => props.matchSummaries.some((m) => m.check))
const flagged = (m) => !!m.check && m.check.verdict !== 'agrees'
// The long line for a pair's verdict: the preview bar and the row's hover.
function verdictText(check) {
  if (!check) return ''
  const v = check.verdict
  if (v === 'holds')
    return t('matchList.verdictLong.holds', {
      photo: trimExt(check.heldName ?? ''),
      conflicts: check.heldConflicts,
      pairs: check.heldPairs,
    })
  if (v === 'agrees')
    return check.epiAgreeFrac != null
      ? t('matchList.verdictLong.agrees', { share: check.epiAgreeFrac })
      : t('matchList.verdictLong.agreesPoints', { n: check.inModel })
  return t(`matchList.verdictLong.${v}`)
}
// The H/F column: shown once any pair has a ratio (a document saved before the ratio
// was kept has none). A pair at the matcher's threshold or above is planar or a pure
// rotation (core/features/pairGate.js): a label, it still links the photos.
const hasHf = computed(() => props.matchSummaries.some((m) => m.hfRatio != null))
const HF_PLANAR = MATCH_TUNING.hfDegenerateRatio
const isPlanar = (m) => m.hfRatio != null && m.hfRatio >= HF_PLANAR
const colCount = computed(() => 3 + (props.hasSparse ? 1 : 0) + (hasHf.value ? 1 : 0) + (hasCheck.value ? 1 : 0))

// ── Filtering + sorting ───────────────────────────────────────────────────────
// Filter by *participating* image, not by column: which of a pair's two images
// lands in A vs B is arbitrary (pairId is the uuid-sorted join), so an A-only
// filter silently hides roughly half the pairs the chosen image appears in.
const filterImage = ref('')
// '' (all pairs) | 'flagged' (any verdict but agrees)
const filterCheck = ref('')

// Distinct image names appearing on *either* side of a pair, for the dropdown.
const imageOptions = computed(() => {
  const names = new Set()
  for (const m of props.matchSummaries) {
    names.add(trimExt(m.nameA))
    names.add(trimExt(m.nameB))
  }
  return [...names].sort((a, b) => a.localeCompare(b))
})

// Trimmed names once per summary list, not per comparison: a sort of 10⁵ pairs runs
// ~2·10⁶ comparisons, and each used to run two regexes.
const trimmedNames = computed(() => {
  const m = new Map()
  for (const s of props.matchSummaries) {
    const a = trimExt(s.nameA),
      b = trimExt(s.nameB)
    m.set(s.pairId, { a, b, aKey: a.toLowerCase(), bKey: b.toLowerCase() })
  }
  return m
})

const filteredSummaries = computed(() => {
  const q = filterImage.value
  const onlyFlagged = filterCheck.value === 'flagged'
  if (!q && !onlyFlagged) return props.matchSummaries
  const names = trimmedNames.value
  return props.matchSummaries.filter((m) => {
    if (onlyFlagged && !flagged(m)) return false
    if (!q) return true
    const n = names.get(m.pairId)
    return n.a === q || n.b === q
  })
})

// Sorted by Image A on open; 'nameA' | 'nameB' | 'inlierCount' | 'usedCount' | 'hfRatio' | 'check'.
// Names sort on their lower-cased trimmed key with plain `<` (compareRaw) — no
// collation, which matters at 10⁵ pairs. The name map is read once per sort (in the
// rows getter), not reactively per comparison. 'check' sorts by VERDICT_RANK (may be
// false, disagrees, overruled, agrees, unchecked).
let sortNames = new Map()
function sortValue(m, key) {
  if (key === 'nameA') return sortNames.get(m.pairId).aKey
  if (key === 'nameB') return sortNames.get(m.pairId).bKey
  if (key === 'check') return VERDICT_RANK[m.check?.verdict] ?? 0
  if (key === 'hfRatio') return m.hfRatio ?? -1
  return m[key]
}
const {
  toggleSort: sortBy,
  sortArrow,
  sorted: displayedSummaries,
} = useTableSort(
  () => {
    sortNames = trimmedNames.value
    return filteredSummaries.value
  },
  sortValue,
  { initialKey: 'nameA', compare: compareRaw },
)

// Only the rows in view are in the DOM (composables/useVirtualList); a project's
// match list runs to tens of thousands of pairs. Row height measured once rendered.
const {
  listRef: matchBodyRef,
  visibleItems: visibleSummaries,
  padTop,
  padBottom,
} = useVirtualList({ items: () => displayedSummaries.value, itemHeight: 32, measure: true })

const selectedSummary = computed(() => props.matchSummaries.find((m) => m.pairId === selectedPairId.value) ?? null)

const selectedEntry = computed(() =>
  selectedPairId.value ? (props.matchStore.get(selectedPairId.value) ?? null) : null,
)

const selectedImgA = computed(() => {
  const s = selectedSummary.value
  return s ? (props.images.find((img) => img.id === s.idA) ?? null) : null
})

const selectedImgB = computed(() => {
  const s = selectedSummary.value
  return s ? (props.images.find((img) => img.id === s.idB) ?? null) : null
})

// The selected pair's matches and both images' keypoints, read on demand (neither is
// resident after a project open — useMatchesStore.ensurePairMatches /
// useImagesStore.ensureKeypoints). A shallowRef: the buffers are never reactive.
const imagesStore = useImagesStore()
const matchesStore = useMatchesStore()
const { log } = useLog()
const preview = shallowRef({ pairId: null, matches: null, kpsA: null, kpsB: null })
let previewRequest = 0
watch(
  [selectedPairId, selectedEntry, selectedImgA, selectedImgB],
  async ([pairId, entry, a, b]) => {
    const req = ++previewRequest
    preview.value = { pairId, matches: null, kpsA: null, kpsB: null }
    if (!pairId || !entry || !a || !b) return
    try {
      const [matches, kpsA, kpsB] = await Promise.all([
        matchesStore.ensurePairMatches(pairId),
        imagesStore.ensureKeypoints(a),
        imagesStore.ensureKeypoints(b),
      ])
      if (req === previewRequest) preview.value = { pairId, matches, kpsA, kpsB }
    } catch (err) {
      // Say why the panel stays empty.
      if (req === previewRequest) log(`Match preview failed: ${err?.message ?? err}`, 'warn', 'Matching')
    }
  },
  { immediate: true },
)

function selectMatch(pairId) {
  selectedPairId.value = selectedPairId.value === pairId ? null : pairId
}

// Draggable width of the left list panel (px). Clamped so it can't swallow the
// preview or shrink below the table's usable width.
const listWidth = ref(360)
let resizing = null
function startResize(e) {
  resizing = { startX: e.clientX, startW: listWidth.value }
  window.addEventListener('mousemove', onResize)
  window.addEventListener('mouseup', stopResize)
  e.preventDefault()
}
function onResize(e) {
  if (!resizing) return
  const w = resizing.startW + (e.clientX - resizing.startX)
  listWidth.value = Math.max(220, Math.min(700, w))
}
function stopResize() {
  resizing = null
  window.removeEventListener('mousemove', onResize)
  window.removeEventListener('mouseup', stopResize)
}
onBeforeUnmount(stopResize)

// Used-correspondence keys for the selected pair — null until a sparse model
// exists, so the preview draws neutral (undifferentiated) matches pre-alignment.
const selectedUsedKeys = computed(() =>
  props.hasSparse && selectedPairId.value ? props.usedKeysOf(selectedPairId.value) : null,
)
</script>

<template>
  <ModalShell
    :title="t('matchList.title')"
    :subtitle="matchSummaries.length ? t('matchList.count', { n: matchSummaries.length }) : ''"
    :aria-label="t('matchList.ariaLabel')"
    width="min(96vw, 1440px)"
    height="min(88vh, 1000px)"
    flush
    @close="emit('close')"
  >
    <template #actions>
      <SegmentedControl
        v-model="viewMode"
        :options="[
          { id: 'list', label: t('matchList.view.list') },
          { id: 'graph', label: t('matchList.view.graph') },
        ]"
      />
    </template>

    <div class="modal-main">
      <!-- Left: match list (or graph) -->
      <div v-if="viewMode === 'graph'" class="graph-panel">
        <MatchGraph
          :match-summaries="matchSummaries"
          :aligned-uuids="alignedUuids"
          :has-sparse="hasSparse"
          :node-positions="nodePositions"
          :model-positions="modelPositions"
          :selected-pair-id="selectedPairId"
          @select="selectMatch"
          @toggle-pair="togglePair"
        />
      </div>
      <div v-else class="list-panel" :style="{ width: listWidth + 'px' }">
        <div v-if="!matchSummaries.length" class="empty">{{ t('matchList.empty') }}</div>
        <template v-else>
          <div class="filter-bar">
            <select v-model="filterImage" class="filter-input" :title="t('matchList.filter.imageTip')">
              <option value="">{{ t('matchList.filter.allImages') }}</option>
              <option v-for="name in imageOptions" :key="name" :value="name">{{ name }}</option>
            </select>
            <button
              v-if="filterImage"
              class="filter-clear"
              :title="t('matchList.filter.clear')"
              :aria-label="t('matchList.filter.clear')"
              @click="filterImage = ''"
            >
              ×
            </button>
            <select v-if="hasCheck" v-model="filterCheck" class="filter-input" :title="t('matchList.filter.checkTip')">
              <option value="">{{ t('matchList.filter.allPairs') }}</option>
              <option value="flagged">{{ t('matchList.filter.flagged') }}</option>
            </select>
          </div>
          <div class="table-scroll">
            <table v-col-resize class="match-table">
              <thead>
                <tr>
                  <th class="sortable" @click="sortBy('nameA')">
                    {{ t('matchList.col.imageA') }}<span class="arrow">{{ sortArrow('nameA') }}</span>
                  </th>
                  <th class="sortable" @click="sortBy('nameB')">
                    {{ t('matchList.col.imageB') }}<span class="arrow">{{ sortArrow('nameB') }}</span>
                  </th>
                  <th class="sortable num-col" @click="sortBy('inlierCount')">
                    {{ t('matchList.col.matches') }}<span class="arrow">{{ sortArrow('inlierCount') }}</span>
                  </th>
                  <th
                    v-if="hasSparse"
                    class="sortable num-col"
                    :title="t('matchList.col.usedTip')"
                    @click="sortBy('usedCount')"
                  >
                    {{ t('matchList.col.used') }}<span class="arrow">{{ sortArrow('usedCount') }}</span>
                  </th>
                  <th
                    v-if="hasHf"
                    class="sortable num-col"
                    :title="t('matchList.col.hfTip', { limit: HF_PLANAR })"
                    @click="sortBy('hfRatio')"
                  >
                    {{ t('matchList.col.hf') }}<span class="arrow">{{ sortArrow('hfRatio') }}</span>
                  </th>
                  <th v-if="hasCheck" class="sortable" :title="t('matchList.col.checkTip')" @click="sortBy('check')">
                    {{ t('matchList.col.check') }}<span class="arrow">{{ sortArrow('check') }}</span>
                  </th>
                </tr>
              </thead>
              <tbody ref="matchBodyRef">
                <tr v-if="!displayedSummaries.length">
                  <td :colspan="colCount" class="empty-row">{{ t('matchList.filter.noRows') }}</td>
                </tr>
                <tr v-if="padTop" class="v-spacer" aria-hidden="true" :style="{ height: padTop + 'px' }">
                  <td :colspan="colCount"></td>
                </tr>
                <tr
                  v-for="m in visibleSummaries"
                  :key="m.pairId"
                  data-vrow
                  class="match-row"
                  :class="{
                    active: m.pairId === selectedPairId,
                    unused: hasSparse && !m.usedCount,
                    excluded: !m.enabled,
                  }"
                  :title="m.enabled ? verdictText(m.check) : t('matchList.excluded')"
                  @click="selectMatch(m.pairId)"
                >
                  <td class="name-cell" :title="m.nameA">
                    <span v-if="!m.enabled" class="excluded-tag" :title="t('matchList.excluded')">⦸</span>
                    {{ trimExt(m.nameA) }}
                  </td>
                  <td class="name-cell" :title="m.nameB">{{ trimExt(m.nameB) }}</td>
                  <td class="num-col">{{ m.inlierCount }}</td>
                  <td v-if="hasSparse" class="num-col" :class="{ dim: !m.usedCount }">{{ m.usedCount }}</td>
                  <td v-if="hasHf" class="num-col hf-cell" :class="{ planar: isPlanar(m) }">
                    <template v-if="m.hfRatio != null">
                      <span v-if="isPlanar(m)" class="planar-tag">{{ t('matchList.planar') }}</span>
                      {{ t('matchList.hfValue', { v: m.hfRatio }) }}
                    </template>
                  </td>
                  <td v-if="hasCheck" class="check-cell" :class="m.check ? `verdict-${m.check.verdict}` : ''">
                    {{ m.check ? t(`matchList.verdict.${m.check.verdict}`) : '' }}
                  </td>
                </tr>
                <tr v-if="padBottom" class="v-spacer" aria-hidden="true" :style="{ height: padBottom + 'px' }">
                  <td :colspan="colCount"></td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>

      <!-- Drag handle to resize the list panel (list view only). -->
      <div v-if="viewMode === 'list'" class="resizer" :title="t('matchList.resize')" @mousedown="startResize" />

      <!-- Right: match viewer preview -->
      <div class="preview-panel">
        <div v-if="selectedSummary" class="preview-bar">
          <div class="preview-text">
            <span class="preview-name">
              <span class="preview-photo" :title="selectedSummary.nameA">{{ trimExt(selectedSummary.nameA) }}</span>
              <span class="preview-sep">↔</span>
              <span class="preview-photo" :title="selectedSummary.nameB">{{ trimExt(selectedSummary.nameB) }}</span>
            </span>
            <span
              v-if="selectedSummary.check"
              class="preview-check"
              :class="`verdict-${selectedSummary.check.verdict}`"
              >{{ verdictText(selectedSummary.check) }}</span
            >
          </div>
          <button
            class="exclude-btn"
            :class="{ on: !selectedSummary.enabled }"
            :title="!selectedSummary.enabled ? t('matchList.exclude.restoreTip') : t('matchList.exclude.excludeTip')"
            @click="togglePair(selectedSummary.pairId)"
          >
            {{ !selectedSummary.enabled ? t('matchList.exclude.restore') : t('matchList.exclude.exclude') }}
          </button>
        </div>
        <div class="preview-body">
          <ViewerMatch
            v-if="selectedImgA && selectedImgB"
            :image-a="selectedImgA"
            :image-b="selectedImgB"
            :matches="preview.matches ?? []"
            :keypoints-a="preview.kpsA"
            :keypoints-b="preview.kpsB"
            :used-keys="selectedUsedKeys"
          />
          <div v-else class="preview-placeholder">
            <span>{{ t('matchList.placeholder') }}</span>
          </div>
        </div>
      </div>
    </div>
  </ModalShell>
</template>

<style scoped>
/* Roomy on purpose: the right panel holds two photos side by side, so the
   preview is the constraint — at 1100×75vh each half was barely wider than a
   thumbnail once the list took its 320px (hence the large width/height). */

/* Two-panel layout */
.modal-main {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden;
}

/* Left list. Width is driven inline (draggable); scrolling lives in .table-scroll
   so the filter bar stays put and only the table overflows. */
.list-panel {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--panel-border);
}

/* Only the table scrolls — horizontally (wide/resized columns) and vertically —
   keeping the filter select above it always visible. */
.table-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

/* Drag handle between the list and the preview. */
.resizer {
  flex-shrink: 0;
  width: 5px;
  cursor: col-resize;
  background: transparent;
}
.resizer:hover {
  background: var(--accent);
}

.empty {
  padding: 24px 16px;
  font-size: 13px;
  color: var(--text-dim);
  font-style: italic;
  text-align: center;
}

.filter-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  background: var(--panel);
  border-bottom: 1px solid var(--panel-border);
}

.filter-input {
  flex: 1;
  /* A select is as wide as its longest option: let it shrink to the panel. */
  min-width: 0;
  background: var(--bg);
  border: 1px solid var(--panel-border);
  border-radius: 4px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  padding: 4px 7px;
  outline: none;
}
.filter-input:focus {
  border-color: var(--accent);
}

.filter-clear {
  background: none;
  border: none;
  color: var(--text-dim);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0 4px;
  border-radius: 4px;
}
.filter-clear:hover {
  background: var(--hover-bg);
  color: var(--text);
}

.match-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.match-table th {
  padding: 8px 12px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  border-bottom: 1px solid var(--panel-border);
  position: sticky;
  top: 0;
  background: var(--panel);
}

.match-table th.sortable {
  cursor: pointer;
  user-select: none;
}
.match-table th.sortable:hover {
  color: var(--text);
}
.match-table th.hf-cell.planar {
  color: var(--tone-warn);
}
.planar-tag {
  margin-right: 4px;
  font-size: 0.85em;
}
.num-col {
  text-align: right;
}
.arrow {
  display: inline-block;
  width: 1em;
  font-size: 9px;
  color: var(--accent);
}

.empty-row {
  padding: 16px 12px !important;
  text-align: center;
  color: var(--text-dim);
  font-style: italic;
}

.match-row {
  cursor: pointer;
}

.match-row:hover td {
  background: var(--hover-bg);
}

.match-row.active td {
  background: rgba(14, 99, 156, 0.22);
}

/* A verified pair that contributed no tie-points to the sparse model. */
.match-row.unused .name-cell {
  color: var(--text-dim);
}

/* A user-excluded pair — greyed with a struck-through name. */
.match-row.excluded td {
  color: var(--text-dim);
}
.match-row.excluded .name-cell {
  text-decoration: line-through;
  opacity: 0.75;
}

.excluded-tag {
  color: var(--tone-bad);
  margin-right: 3px;
}

.match-row td {
  padding: 7px 12px;
  border-bottom: 1px solid var(--panel-border);
  color: var(--text);
}

/* Fixed row height for the virtual list (measured once rendered). Names never
   wrap (.name-cell nowrap), so every row is one line tall. */
.match-row {
  height: 32px;
}
.v-spacer > td {
  padding: 0;
  border: 0;
}

.name-cell {
  max-width: 120px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.num-col {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dim {
  color: var(--text-dim);
}

/* Left graph panel (replaces the list when the Graph view is active) — wider than
   the list since a force layout needs room to breathe. */
.graph-panel {
  flex: 1;
  min-width: 0;
  position: relative;
  border-right: 1px solid var(--panel-border);
}

/* Right preview */
.preview-panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

/* Selected-pair action bar above the preview */
.preview-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--panel-border);
}

/* Each photo name is cut short on its own, so both stay in view however long. */
.preview-name {
  display: flex;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  color: var(--text);
  white-space: nowrap;
}
.preview-photo {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.preview-sep {
  flex-shrink: 0;
  color: var(--text-dim);
}

.exclude-btn {
  flex-shrink: 0;
  background: none;
  border: 1px solid var(--panel-border);
  border-radius: 5px;
  color: var(--text-dim);
  font: inherit;
  font-size: 12px;
  padding: 4px 12px;
  cursor: pointer;
}

.exclude-btn:hover {
  background: var(--hover-bg);
  color: var(--text);
}
.exclude-btn.on {
  border-color: var(--tone-bad);
  color: var(--tone-bad);
}

/* Fills the remaining preview height; ViewerMatch positions itself absolute inset:0 */
.preview-body {
  flex: 1;
  position: relative;
  min-height: 0;
}

.preview-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-dim);
  font-style: italic;
}

/* The model check (core/sfm/pairAgreement.js): a pair that may be false stands out; the
   other disagreeing verdicts are quieter, since "overruled" is sometimes a true pair. */
.check-cell {
  white-space: nowrap;
  color: var(--text-dim);
  font-size: 12px;
}
.verdict-holds {
  color: #e0902c;
  font-weight: 600;
}
.verdict-disagrees,
.verdict-overruled {
  color: #c98a6a;
}

.preview-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.preview-check {
  font-size: 11px;
  color: var(--text-dim);
}
.preview-check.verdict-holds {
  font-weight: 400;
}
</style>
