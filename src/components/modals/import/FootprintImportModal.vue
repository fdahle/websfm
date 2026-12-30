<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { ref, computed } from 'vue'
import CrsPicker from '../../controls/CrsPicker.vue'
import ModalShell from '../ui/ModalShell.vue'
import { geoJsonToFootprints, geoJsonToLines, guessNameKey } from '../../../core/io/geojson.js'
import { makeNameResolver } from '../../../core/io/nameMatch.js'
import { useI18n } from '../../../composables/useI18n.js'

// The layer import: a file's polygons become a polygon layer (each linked to the photo
// it names, for footprints) and its lines a line layer, both in Reference Data.
const props = defineProps({
  features: { type: Array, default: () => [] },
  propertyKeys: { type: Array, default: () => [] },
  detectedCrs: { type: String, default: 'EPSG:4326' },
  fileName: { type: String, default: '' },
  projectCrs: { type: String, default: 'EPSG:4326' },
  images: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'import'])
const { t } = useI18n()

const sourceCrs = ref(props.detectedCrs || props.projectCrs)
const nameKey = ref(guessNameKey(props.propertyKeys))

// Polygons and lines rebuilt whenever the chosen name field changes.
const built = computed(() => geoJsonToFootprints(props.features, nameKey.value))
const lines = computed(() => geoJsonToLines(props.features, nameKey.value))
const what = computed(() =>
  built.value.length && lines.value.length ? 'both' : lines.value.length ? 'lines' : 'polygons',
)

// Resolve an image name to an image id with THE name rule (core/io/nameMatch.js) —
// the one useFootprintsStore links the imported footprints with, so the preview's
// "matched" count is the import's. Indexed once per image list: a per-footprint scan
// of every image was O(footprints × images) per keystroke in the name-field select.
const resolveImage = computed(() => makeNameResolver(props.images))
function matchImage(imageName) {
  return resolveImage.value(imageName)
}

const PREVIEW_ROWS = 12
const allRows = computed(() => [
  ...built.value.map((fp) => ({
    name: fp.name,
    type: 'polygon',
    vertices: fp.rings.reduce((n, r) => n + r.length, 0),
    matched: !!matchImage(fp.imageName),
    level: null,
  })),
  ...lines.value.map((l) => ({
    name: l.name,
    type: 'line',
    vertices: l.paths.reduce((n, p) => n + p.length, 0),
    matched: null,
    level: l.level,
  })),
])
const preview = computed(() => allRows.value.slice(0, PREVIEW_ROWS))
const hidden = computed(() => allRows.value.length - preview.value.length)

const matchedCount = computed(() => built.value.filter((fp) => matchImage(fp.imageName)).length)
const heightCount = computed(() => lines.value.filter((l) => l.level != null).length)
const canImport = computed(() => built.value.length > 0 || lines.value.length > 0)
const importReason = computed(() => (canImport.value ? null : t('importLayer.noneReason')))

function doImport() {
  if (!canImport.value) return
  emit('import', { footprints: built.value, lines: lines.value, sourceCrs: sourceCrs.value, name: props.fileName })
}
</script>

<template>
  <ModalShell
    :title="t('importLayer.title', { what })"
    :aria-label="t('importLayer.title', { what })"
    width="620px"
    flush
    @close="emit('close')"
  >
    <div class="import-body">
      <div class="filename">{{ fileName }}</div>

      <div class="controls">
        <div class="ctrl" v-if="propertyKeys.length">
          <label class="ctrl-label">{{ t('importLayer.nameField', { what }) }}</label>
          <select v-model="nameKey" class="ctrl-input">
            <option v-for="k in propertyKeys" :key="k" :value="k">{{ k }}</option>
          </select>
        </div>
        <div class="ctrl ctrl-crs">
          <label class="ctrl-label">{{ t('importLayer.crs') }}</label>
          <CrsPicker v-model="sourceCrs" />
        </div>
      </div>

      <label class="section-label">{{ t('importLayer.preview') }}</label>
      <div class="table-wrap">
        <table class="preview">
          <thead>
            <tr>
              <th>{{ t('importLayer.col.name') }}</th>
              <th v-if="what === 'both'">{{ t('importLayer.col.type') }}</th>
              <th>{{ t('importLayer.col.vertices') }}</th>
              <th v-if="built.length">{{ t('importLayer.col.matched') }}</th>
              <th v-if="lines.length">{{ t('importLayer.col.height') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, i) in preview" :key="i">
              <td>{{ p.name }}</td>
              <td v-if="what === 'both'">{{ t(`importLayer.type.${p.type}`) }}</td>
              <td>{{ t('importLayer.number', { n: p.vertices }) }}</td>
              <td v-if="built.length">
                <template v-if="p.matched != null">
                  <span v-if="p.matched" class="ok">✓</span>
                  <span v-else class="dim">{{ t('importLayer.noMatch') }}</span>
                </template>
              </td>
              <td v-if="lines.length">{{ p.level != null ? t('importLayer.number', { n: p.level }) : '' }}</td>
            </tr>
            <tr v-if="hidden > 0">
              <td class="dim" colspan="5">{{ t('importLayer.more', { n: hidden }) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="summary">
        <span v-if="!canImport" class="warn">{{ t('importLayer.none') }}</span>
        <template v-else>
          <span v-if="built.length" class="ok">
            {{ t('importLayer.summary.polygons', { n: built.length, matched: matchedCount }) }}
          </span>
          <span v-if="lines.length" class="ok">
            {{ t('importLayer.summary.lines', { n: lines.length, heights: heightCount }) }}
          </span>
        </template>
      </div>
    </div>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!canImport" :title="importReason" @click="doImport">
        {{ t('importLayer.import') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped src="../ui/import-modal.css"></style>
<style scoped>
/* Only what differs from the shared import-preview styling (see ui/import-modal.css).
   This modal has no column-role assignment (no ColumnMappingTable): it styles its
   header row directly and keeps body cells in the UI font. */
.controls {
  grid-template-columns: auto 1fr;
}
.preview th {
  background: var(--bg);
  color: var(--text-dim);
  font-weight: 600;
  position: sticky;
  top: 0;
}
.preview td {
  color: var(--text);
}
td .ok {
  color: #3fae6a;
}
td .dim,
td.dim {
  color: var(--text-dim);
}
.summary span + span {
  margin-left: 12px;
}
</style>
