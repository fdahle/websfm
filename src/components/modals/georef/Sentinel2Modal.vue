<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import WarnBox from '../ui/WarnBox.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import DataTable from '../ui/DataTable.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import SearchAreaMapModal from './SearchAreaMapModal.vue'
import { useFootprintsStore } from '../../../stores/useFootprintsStore.js'
import { useLog } from '../../../composables/useLog.js'
import { t, txError } from '../../../composables/useI18n.js'
import {
  sentinel2Area,
  searchSentinel2,
  fetchSentinel2Scene,
  sentinel2Outline,
} from '../../../composables/useSentinel2.js'
import { windowAcrossKm } from '../../../core/sentinel2.js'
import { bboxFacts } from '../../../core/areaBox.js'
import { SENTINEL2_DEFAULTS } from '../../../core/defaults.user.js'
import { SENTINEL2_TUNING } from '../../../core/tuning.js'
import { checkNumberFields } from '../../../utils/numberFields.js'

// Find GCPs ▸ Sentinel-2…: list the Sentinel-2 L2A scenes over the search area (the
// Earth Search catalogue), and fetch the chosen one's window as a reference
// orthophoto (composables/useSentinel2.js). A workbench: a search and a result table.
// Mark on a map… draws the area by hand (SearchAreaMapModal): it becomes a polygon
// layer, and `area` tells Find GCPs to search within it too.
const props = defineProps({ searchSetId: { type: String, default: '' } })
const emit = defineEmits(['close', 'fetched', 'area'])
const { log } = useLog()

const settings = ref({
  maxCloud: SENTINEL2_DEFAULTS.maxCloud,
  from: SENTINEL2_DEFAULTS.from,
  to: SENTINEL2_DEFAULTS.to,
})
const area = ref(null),
  areaReady = ref(false),
  result = ref(null), // { scenes, anyScene, maxCloud, dated } of the last search
  chosenId = ref(''),
  busy = ref(''),
  error = ref('')
const scenes = computed(() => result.value?.scenes ?? null)
const setId = ref(props.searchSetId || ''),
  mapOpen = ref(false)
async function loadArea() {
  areaReady.value = false
  error.value = ''
  area.value = null
  try {
    area.value = await sentinel2Area(setId.value || null)
  } catch (err) {
    error.value = txError(err)
  }
  areaReady.value = true
}
onMounted(loadArea)

// A box marked on the map: a new polygon layer, now the search area here and in Find GCPs.
async function useMarked(bbox) {
  mapOpen.value = false
  const id = await useFootprintsStore().addSearchArea(bbox)
  if (!id) return
  setId.value = id
  emit('area', id)
  result.value = null
  chosenId.value = ''
  await loadArea()
}

// Where the area is and how large, so an area in the wrong place shows before a search.
const areaLine = computed(() => {
  const a = area.value
  if (!a) return ''
  return t('sentinel2.area.line', { kind: a.kind ?? 'gps', name: a.name ?? '', ...bboxFacts(a.bbox) })
})
// The widest window a fetch reads (SENTINEL2_TUNING.maxPx 10 m pixels), against this
// area's with its margin: a wider one cannot be fetched, whatever the scene.
const tooWide = computed(() => {
  if (!area.value) return null
  const { padFraction, minPad, maxPx } = SENTINEL2_TUNING
  const across = windowAcrossKm(area.value.bbox, { padFraction, minPad }),
    max = (maxPx * 10) / 1000
  return across > max ? { across, max } : null
})
const numbers = computed(() =>
  checkNumberFields(
    { maxCloud: settings.value.maxCloud },
    { maxCloud: { label: { key: 'sentinel2.field.maxCloud' }, min: 0, max: 100 } },
  ),
)
const searchReason = computed(() =>
  !area.value
    ? t('sentinel2.disabled.noArea')
    : tooWide.value
      ? t('sentinel2.disabled.tooWide')
      : busy.value
        ? t('sentinel2.disabled.busy')
        : !numbers.value.valid
          ? t('common.invalidNumbers', { fields: [{ key: 'sentinel2.field.maxCloud' }] })
          : null,
)
const chosen = computed(() => scenes.value?.find((s) => s.id === chosenId.value) ?? null)

// The chosen scene's thumbnail (the whole tile), with the window a fetch reads
// outlined on it: cloud or an empty half over the area shows before the fetch.
const outline = ref(null),
  thumbFailed = ref(false)
watch(chosen, async (scene) => {
  outline.value = null
  thumbFailed.value = false
  if (!scene || !area.value) return
  const box = await sentinel2Outline(scene, area.value)
  if (chosen.value === scene) outline.value = box
})
const outlineStyle = computed(() => {
  const o = outline.value
  if (!o) return null
  const pc = (v) => `${(100 * v).toFixed(2)}%`
  return { left: pc(o.left), top: pc(o.top), width: pc(o.width), height: pc(o.height) }
})

async function search() {
  busy.value = 'search'
  error.value = ''
  const { maxCloud, from, to } = settings.value
  try {
    const found = await searchSentinel2(area.value, settings.value, { onLog: log })
    result.value = { ...found, maxCloud, dated: from || to ? 'yes' : 'no' }
    chosenId.value = found.scenes[0]?.id ?? ''
  } catch (err) {
    error.value = txError(err)
  } finally {
    busy.value = ''
  }
}
async function fetchScene() {
  busy.value = 'fetch'
  error.value = ''
  try {
    const meta = await fetchSentinel2Scene(chosen.value, area.value, { onLog: log })
    emit('fetched', meta)
  } catch (err) {
    error.value = txError(err)
    busy.value = ''
  }
}

const pct = (v) => (v == null ? '—' : t('sentinel2.percent', { v: v < 10 ? Math.round(10 * v) / 10 : Math.round(v) }))
const COLUMNS = computed(() => [
  { key: 'date', label: t('sentinel2.column.date') },
  { key: 'tile', label: t('sentinel2.column.tile') },
  { key: 'cloud', label: t('sentinel2.column.cloud'), align: 'right', format: pct },
  { key: 'snow', label: t('sentinel2.column.snow'), align: 'right', format: pct },
  {
    key: 'coverage',
    label: t('sentinel2.column.covers'),
    align: 'right',
    format: (v) => pct(v == null ? null : 100 * v),
  },
])
const rowClass = (row) => ({ 's2-chosen': row.id === chosenId.value })
</script>

<template>
  <ModalShell :title="t('sentinel2.title')" width="820px" @close="emit('close')">
    <p class="s2-intro">{{ t('sentinel2.intro') }}</p>
    <SettingsGroup :title="t('sentinel2.area.group')">
      <WarnBox v-if="areaReady && !area && !error">{{ t('sentinel2.noArea') }}</WarnBox>
      <p v-else-if="area || !areaReady" class="s2-line">{{ area ? areaLine : t('sentinel2.area.finding') }}</p>
      <WarnBox v-if="tooWide">{{ t('sentinel2.area.tooWide', tooWide) }}</WarnBox>
      <div>
        <button
          class="link-btn"
          :disabled="!areaReady || !!busy"
          :title="busy ? t('sentinel2.disabled.busy') : !areaReady ? t('sentinel2.disabled.finding') : null"
          @click="mapOpen = true"
        >
          {{ area ? t('sentinel2.area.change') : t('sentinel2.area.mark') }}
        </button>
      </div>
    </SettingsGroup>
    <Teleport to="body">
      <SearchAreaMapModal
        v-if="mapOpen"
        :initial-bbox="area?.bbox ?? null"
        @close="mapOpen = false"
        @picked="useMarked"
      />
    </Teleport>

    <SettingsGroup :title="t('sentinel2.scenes.group')">
      <div class="s2-row">
        <SettingsField label-for="s2-cloud" unit="%">
          <template #label
            ><FieldHelp
              op="georeferencing"
              param="sentinel2Cloud"
              :value="settings.maxCloud"
              :default-value="SENTINEL2_DEFAULTS.maxCloud"
              >{{ t('sentinel2.field.maxCloud') }}</FieldHelp
            ></template
          >
          <input
            id="s2-cloud"
            v-model.number="settings.maxCloud"
            :aria-invalid="numbers.bad.maxCloud"
            class="field-input"
            type="number"
            min="0"
            max="100"
            step="5"
          />
        </SettingsField>
        <SettingsField :label="t('sentinel2.field.from')" label-for="s2-from">
          <input id="s2-from" v-model="settings.from" class="field-input" type="date" />
        </SettingsField>
        <SettingsField :label="t('sentinel2.field.to')" label-for="s2-to">
          <input id="s2-to" v-model="settings.to" class="field-input" type="date" />
        </SettingsField>
      </div>
      <p v-if="busy === 'search'" class="s2-line" role="status">{{ t('sentinel2.scenes.asking') }}</p>
      <template v-else-if="result">
        <p v-if="scenes.length" class="s2-line">{{ t('sentinel2.scenes.found', { n: scenes.length }) }}</p>
        <p v-else-if="result.anyScene" class="s2-line">
          {{ t('sentinel2.scenes.noneFiltered', { maxCloud: result.maxCloud, dated: result.dated }) }}
        </p>
        <WarnBox v-else>{{ t('sentinel2.scenes.noneAnywhere') }}</WarnBox>
        <div v-if="scenes.length" class="s2-results">
          <DataTable
            class="s2-table"
            :columns="COLUMNS"
            :rows="scenes"
            :row-class="rowClass"
            @row-click="(row) => (chosenId = row.id)"
          />
          <figure v-if="chosen" class="s2-preview">
            <div class="s2-thumb">
              <!-- crossorigin: the app is cross-origin isolated (COEP), and the catalogue's
                   bucket answers CORS. -->
              <img
                v-if="chosen.thumbnail && !thumbFailed"
                :key="chosen.id"
                :src="chosen.thumbnail"
                crossorigin="anonymous"
                :alt="t('sentinel2.preview.alt', { tile: chosen.tile, date: chosen.date })"
                @error="thumbFailed = true"
              />
              <span v-else class="s2-thumb-none">{{ t('sentinel2.preview.none') }}</span>
              <span v-if="outlineStyle" class="s2-outline" :style="outlineStyle"></span>
            </div>
            <figcaption>{{ t('sentinel2.preview.caption', { tile: chosen.tile, date: chosen.date }) }}</figcaption>
          </figure>
        </div>
        <WarnBox v-if="chosen && chosen.coverage != null && chosen.coverage < 0.99">{{
          t('sentinel2.scenes.partial', { share: pct(100 * chosen.coverage) })
        }}</WarnBox>
      </template>
    </SettingsGroup>
    <p v-if="busy === 'fetch'" class="s2-line" role="status">{{ t('sentinel2.reading', { date: chosen?.date }) }}</p>
    <p v-if="error" class="s2-error" role="alert">{{ error }}</p>
    <p class="field-hint">{{ t('sentinel2.note', { sigma: SENTINEL2_DEFAULTS.horizontalAccuracy }) }}</p>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button
        class="btn"
        :class="{ 'btn-primary': !scenes?.length }"
        :disabled="!!searchReason"
        :title="searchReason"
        @click="search"
      >
        {{ t('sentinel2.search', { again: result ? 'yes' : 'no' }) }}
      </button>
      <button
        v-if="scenes?.length"
        class="btn btn-primary"
        :disabled="!chosen || !!busy"
        :title="busy ? t('sentinel2.disabled.busy') : !chosen ? t('sentinel2.disabled.choose') : null"
        @click="fetchScene"
      >
        {{ t('sentinel2.fetch', { date: chosen?.date ?? '' }) }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.s2-intro,
.s2-line {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-dim);
}
.s2-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.s2-row .field-input {
  width: 140px;
}
.s2-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
.s2-results {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-start;
}
.s2-results .s2-table {
  flex: 1 1 380px;
  min-width: 0;
}
.s2-preview {
  flex: 0 0 220px;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.s2-thumb {
  position: relative;
  width: 220px;
  height: 220px;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg);
}
.s2-thumb img {
  display: block;
  width: 100%;
  height: 100%;
}
.s2-thumb-none {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 12px;
  color: var(--text-dim);
}
/* Two strokes, so the box reads on snow and on dark water alike. */
.s2-outline {
  position: absolute;
  border: 2px solid var(--accent);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6);
  min-width: 6px;
  min-height: 6px;
  pointer-events: none;
}
.s2-preview figcaption {
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-dim);
}
.s2-table {
  max-height: 220px;
  overflow: auto;
  border: 1px solid var(--panel-border);
  border-radius: 6px;
}
.s2-table :deep(.dt-row) {
  cursor: pointer;
}
.s2-table :deep(.dt-row.s2-chosen) {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
}
</style>
