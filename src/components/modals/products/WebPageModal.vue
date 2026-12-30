<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { computed, reactive, watch } from 'vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import WarnBox from '../ui/WarnBox.vue'
import FileNameField from '../ui/FileNameField.vue'
import { WEB_PAGE_DEFAULTS } from '../../../core/defaults.user.js'
import { defaultExportName } from '../../../core/exportNames.js'
import { estimateSharePage, hostsTooSmall, shareTiles } from '../../../core/products/sharePage.js'
import { webPageEffects } from '../../../core/stepEffects/webPage.js'
import { rasterFootprint } from '../../../composables/exports/rasterFootprint.js'
import { clipCompareBox, joinBoxes, overlapBox, shareRasterGeo } from '../../../composables/exports/webPage.js'
import { fmtBytes, t } from '../../../composables/useI18n.js'

// Export ▸ Web Page: what goes on the page, how fine, and what it says
// (composables/exports/webPage.js writes it). The page is public, so everything in it is a
// choice made here, and what gives something away about the survey starts off.
const props = defineProps({
  // The project's orthophotos and DEMs, the main one first (raster records).
  orthos: { type: Array, default: () => [] },
  dems: { type: Array, default: () => [] },
  // Imported reference orthophotos and DEMs, for before/after swipe and DEM of difference.
  referenceRasters: { type: Array, default: () => [] },
  // Visible map vector layers (contours, polygons, 3D digitized lines).
  vectorLayers: { type: Array, default: () => [] },
  // The meshes and point clouds ({ id, name, kind, count, textured, main }), and their
  // texture pages ({ id: { pages, pixels } }).
  models: { type: Array, default: () => [] },
  textures: { type: Object, default: () => ({}) },
  // The sparse model is georeferenced: its cameras have a place on the map.
  hasGeoref: { type: Boolean, default: false },
  nameBase: { type: String, default: 'project' },
  // The day or days of the photos ('2026-05-04'), or ''.
  captured: { type: String, default: '' },
})
const emit = defineEmits(['close', 'run'])

const inCrs = (r) => !!r.crs && r.crs !== 'local' && !r.crsUnresolved
const meshes = computed(() => props.models.filter((m) => m.kind === 'mesh'))
const clouds = computed(() => props.models.filter((m) => m.kind !== 'mesh'))
// A mesh when there is one (the textured one first), else the dense cloud: both make a page
// slower to upload, and a sparse model is not a result to show.
const firstMesh =
  meshes.value.find((m) => m.textured && m.main) ?? meshes.value.find((m) => m.textured) ?? meshes.value[0]
const firstCloud =
  clouds.value.find((c) => c.kind === 'dense' && c.main) ?? clouds.value.find((c) => c.kind === 'dense')
const settings = reactive({
  ...WEB_PAGE_DEFAULTS,
  orthoId: props.orthos.find(inCrs)?.id ?? '',
  demId: props.dems.find(inCrs)?.id ?? '',
  compareId: '',
  meshId: firstMesh?.id ?? '',
  cloudId: firstMesh ? '' : (firstCloud?.id ?? ''),
  title: props.nameBase,
  note: '',
  date: props.captured,
  credit: '',
  fileName: '',
})
const find = (list, id) => list.find((x) => x.id === id) ?? null
const ortho = computed(() => find(props.orthos, settings.orthoId))
const dem = computed(() => find(props.dems, settings.demId))

// Other project products and imported reference rasters available for swipe comparison.
const compareChoices = computed(() => {
  const otherOrthos = props.orthos.filter((r) => r.id !== settings.orthoId)
  const otherDems = props.dems.filter((r) => r.id !== settings.demId)
  const refs = props.referenceRasters.map((r) => ({ ...r, external: true }))
  return [...otherOrthos, ...otherDems, ...refs]
})
watch(compareChoices, (list) => {
  if (settings.compareId && !list.some((r) => r.id === settings.compareId && inCrs(r))) settings.compareId = ''
})
const compare = computed(() => find(compareChoices.value, settings.compareId))
const canDod = computed(() => !!(dem.value && compare.value?.kind === 'dem'))
const mesh = computed(() => find(meshes.value, settings.meshId))
const cloud = computed(() => find(clouds.value, settings.cloudId))
const hasMap = computed(() => !!(ortho.value || dem.value || compare.value))

// Each raster's place on the map, worked out when it is first chosen (its CRS may have to be
// loaded): { id: { bbox, gsd } }, null when it failed.
const boxes = reactive({})
watch(
  [ortho, dem, compare],
  (list) => {
    for (const r of list) {
      if (!r || r.id in boxes) continue
      rasterFootprint(shareRasterGeo(r), r.crs).then(
        (box) => (boxes[r.id] = box),
        () => (boxes[r.id] = null),
      )
    }
  },
  { immediate: true },
)
const primaryBbox = computed(() =>
  joinBoxes(ortho.value && boxes[ortho.value.id]?.bbox, dem.value && boxes[dem.value.id]?.bbox),
)
const tilesOf = (r) => (r && boxes[r.id] ? shareTiles(boxes[r.id], settings.zoomsLess) : null)
const compareTiles = computed(() => {
  const r = compare.value
  const b = r && boxes[r.id]
  if (!b) return null
  const bbox = r.external && primaryBbox.value ? clipCompareBox(primaryBbox.value, b.bbox) : b.bbox
  return shareTiles({ bbox, gsd: b.gsd }, settings.zoomsLess)
})
const dodTiles = computed(() => {
  if (!settings.dod || !canDod.value) return null
  const a = dem.value && boxes[dem.value.id],
    b = compare.value && boxes[compare.value.id]
  if (!a || !b) return null
  const bbox = overlapBox(a.bbox, b.bbox)
  return bbox ? shareTiles({ bbox, gsd: Math.max(a.gsd, b.gsd) }, settings.zoomsLess) : null
})
const vectorBytes = computed(() => {
  if (!settings.vectors || !hasMap.value || !props.vectorLayers.length) return 0
  let pts = 0
  for (const s of props.vectorLayers)
    for (const fp of s.footprints ?? []) {
      for (const ring of fp.rings ?? []) pts += ring.length
      for (const line of fp.lines ?? []) pts += line.length
    }
  return Math.max(512, pts * 28)
})
const estimate = computed(() => {
  for (const r of [ortho.value, dem.value, compare.value]) if (r && !(r.id in boxes)) return null
  const texture = props.textures[settings.meshId] ?? { pages: 0, pixels: 0 }
  const side = settings.textureSide
  return estimateSharePage({
    ortho: tilesOf(ortho.value),
    dem: tilesOf(dem.value),
    compare: compareTiles.value,
    compareIsDem: compare.value?.kind === 'dem',
    dod: dodTiles.value,
    vectorBytes: vectorBytes.value,
    points: cloud.value?.count ?? 0,
    triangles: mesh.value?.count ?? 0,
    texturePages: texture.pages,
    texturePixels: side ? Math.min(texture.pixels, texture.pages * side * side) : texture.pixels,
    downloads: settings.downloads ? [ortho.value, dem.value].filter(Boolean).map(fileBytes) : [],
  })
})
// A DEM without a stored file is written for the page: its heights, before compression.
const fileBytes = (r) => r.cog?.size ?? 4 * r.width * r.height
const cell = computed(() => {
  const cells = [tilesOf(ortho.value), tilesOf(dem.value), compareTiles.value].filter(Boolean).map((x) => x.cell)
  if (!cells.length) return ''
  const c = Math.min(...cells)
  const n = Number((c < 1 ? c * 100 : c).toPrecision(2))
  return t(c < 1 ? 'webPage.cm' : 'webPage.m', { n })
})
const tooSmall = computed(() =>
  estimate.value ? hostsTooSmall(estimate.value).map((h) => ({ ...h, size: fmtBytes(h.limit) })) : [],
)
const effects = computed(() =>
  webPageEffects(settings, {
    ortho: !!ortho.value,
    dem: !!dem.value,
    compare: !!compare.value,
    dod: !!(settings.dod && canDod.value),
    vectors: !!(settings.vectors && hasMap.value && props.vectorLayers.length),
    mesh: !!mesh.value,
    cloud: !!cloud.value,
    cell: cell.value,
    estimate: estimate.value && { ...estimate.value, size: fmtBytes(estimate.value.bytes) },
  }),
)

// Why a choice is greyed out ('' when it is not).
const whyNone = (list) => (list.length ? null : t('webPage.disabled.none'))
const whyCompareNone = computed(() => (compareChoices.value.length ? null : t('webPage.disabled.noCompare')))
const whyRaster = (r) => (inCrs(r) ? null : t('webPage.disabled.local'))
const whyNoDod = computed(() => (canDod.value ? null : t('webPage.disabled.noDod')))
const whyNoTexture = computed(() => (mesh.value?.textured ? null : t('webPage.disabled.noTexture')))
const whyNoMap = computed(() => (hasMap.value ? null : t('webPage.disabled.noMap')))
const whyNoDownloads = computed(() => (ortho.value || dem.value ? null : t('webPage.disabled.noMap')))
const whyNoVectors = computed(
  () => whyNoMap.value ?? (props.vectorLayers.length ? null : t('webPage.disabled.noVectors')),
)
const whyNoCameras = computed(() => whyNoMap.value ?? (props.hasGeoref ? null : t('webPage.disabled.noGeoref')))
const blocked = computed(() => (hasMap.value || mesh.value || cloud.value ? null : t('webPage.disabled.nothing')))

const contents = computed(() => [
  { key: 'orthoId', label: t('webPage.field.ortho'), items: props.orthos, why: whyRaster },
  { key: 'demId', label: t('webPage.field.dem'), items: props.dems, why: whyRaster },
  { key: 'meshId', label: t('webPage.field.mesh'), items: meshes.value, why: () => null },
  { key: 'cloudId', label: t('webPage.field.cloud'), items: clouds.value, why: () => null },
])
const defaultName = computed(() => defaultExportName('webPage', { base: props.nameBase }))

function run() {
  // What a greyed-out choice still holds is not on the page.
  emit('run', {
    ...settings,
    dod: settings.dod && canDod.value,
    vectors: settings.vectors && !whyNoVectors.value,
    cameras: settings.cameras && !whyNoCameras.value,
    background: settings.background && hasMap.value,
    downloads: settings.downloads && !whyNoDownloads.value,
  })
}
</script>

<template>
  <ModalShell :title="t('webPage.title')" @close="emit('close')">
    <p class="field-hint">{{ t('webPage.intro') }}</p>
    <SettingsStep step="1" :title="t('webPage.step.contents')" :effect="effects.contents">
      <SettingsField v-for="c in contents" :key="c.key" :label="c.label" :label-for="`wp-${c.key}`">
        <select
          :id="`wp-${c.key}`"
          v-model="settings[c.key]"
          class="field-select"
          :disabled="!c.items.length"
          :title="whyNone(c.items)"
        >
          <option value="">{{ t('webPage.field.none') }}</option>
          <option v-for="it in c.items" :key="it.id" :value="it.id" :disabled="!!c.why(it)" :title="c.why(it)">
            {{ it.name }}
          </option>
        </select>
      </SettingsField>
      <SettingsField label-for="wp-compare">
        <template #label
          ><FieldHelp op="web-page" param="compareId">{{ t('webPage.field.compare') }}</FieldHelp></template
        >
        <select
          id="wp-compare"
          v-model="settings.compareId"
          class="field-select"
          :disabled="!!whyCompareNone"
          :title="whyCompareNone"
        >
          <option value="">{{ t('webPage.field.none') }}</option>
          <option
            v-for="it in compareChoices"
            :key="it.id"
            :value="it.id"
            :disabled="!!whyRaster(it)"
            :title="whyRaster(it)"
          >
            {{ it.name }}
          </option>
        </select>
      </SettingsField>
      <label class="checkbox-row" :title="whyNoDod"
        ><input v-model="settings.dod" type="checkbox" class="checkbox" :disabled="!!whyNoDod" :title="whyNoDod" />
        <FieldHelp op="web-page" param="dod" :value="settings.dod" :default-value="WEB_PAGE_DEFAULTS.dod">{{
          t('webPage.field.dod')
        }}</FieldHelp></label
      >
    </SettingsStep>
    <SettingsStep step="2" :title="t('webPage.step.detail')" :effect="effects.detail">
      <SettingsField label-for="wp-zooms">
        <template #label
          ><FieldHelp op="web-page" param="zoomsLess">{{ t('webPage.field.zooms') }}</FieldHelp></template
        >
        <select
          id="wp-zooms"
          v-model.number="settings.zoomsLess"
          class="field-select"
          :disabled="!!whyNoMap"
          :title="whyNoMap"
        >
          <option :value="0">{{ t('webPage.field.full') }}</option>
          <option :value="1">{{ t('webPage.field.half') }}</option>
          <option :value="2">{{ t('webPage.field.quarter') }}</option>
        </select>
      </SettingsField>
      <SettingsField label-for="wp-texture">
        <template #label
          ><FieldHelp op="web-page" param="textureSide">{{ t('webPage.field.texture') }}</FieldHelp></template
        >
        <select
          id="wp-texture"
          v-model.number="settings.textureSide"
          class="field-select"
          :disabled="!!whyNoTexture"
          :title="whyNoTexture"
        >
          <option v-for="n in [1024, 2048]" :key="n" :value="n">{{ t('webPage.field.textureSide', { n }) }}</option>
          <option :value="0">{{ t('webPage.field.textureFull') }}</option>
        </select>
      </SettingsField>
      <WarnBox v-for="h in tooSmall" :key="h.id">{{ t('webPage.host', h) }}</WarnBox>
    </SettingsStep>
    <SettingsStep step="3" :title="t('webPage.step.text')" :effect="effects.text">
      <SettingsField :label="t('webPage.field.pageTitle')" label-for="wp-title">
        <input id="wp-title" v-model="settings.title" type="text" class="field-input wide" maxlength="120" />
      </SettingsField>
      <SettingsField :label="t('webPage.field.note')" label-for="wp-note">
        <textarea
          id="wp-note"
          v-model="settings.note"
          class="field-input wide"
          rows="2"
          maxlength="1000"
          :placeholder="t('webPage.field.notePlaceholder')"
        ></textarea>
      </SettingsField>
      <SettingsField :label="t('webPage.field.date')" label-for="wp-date">
        <input id="wp-date" v-model="settings.date" type="text" class="field-input" maxlength="60" />
      </SettingsField>
      <SettingsField :label="t('webPage.field.credit')" label-for="wp-credit">
        <input
          id="wp-credit"
          v-model="settings.credit"
          type="text"
          class="field-input wide"
          maxlength="200"
          :placeholder="t('webPage.field.creditPlaceholder')"
        />
      </SettingsField>
    </SettingsStep>
    <SettingsStep step="4" :title="t('webPage.step.extras')" :effect="effects.extras">
      <label class="checkbox-row" :title="whyNoVectors"
        ><input
          v-model="settings.vectors"
          type="checkbox"
          class="checkbox"
          :disabled="!!whyNoVectors"
          :title="whyNoVectors"
        />
        <FieldHelp op="web-page" param="vectors" :value="settings.vectors" :default-value="WEB_PAGE_DEFAULTS.vectors">{{
          t('webPage.field.vectors')
        }}</FieldHelp></label
      >
      <label class="checkbox-row" :title="whyNoDownloads"
        ><input
          v-model="settings.downloads"
          type="checkbox"
          class="checkbox"
          :disabled="!!whyNoDownloads"
          :title="whyNoDownloads"
        />
        <FieldHelp
          op="web-page"
          param="downloads"
          :value="settings.downloads"
          :default-value="WEB_PAGE_DEFAULTS.downloads"
          >{{ t('webPage.field.downloads') }}</FieldHelp
        ></label
      >
      <label class="checkbox-row" :title="whyNoCameras"
        ><input
          v-model="settings.cameras"
          type="checkbox"
          class="checkbox"
          :disabled="!!whyNoCameras"
          :title="whyNoCameras"
        />
        <FieldHelp op="web-page" param="cameras" :value="settings.cameras" :default-value="WEB_PAGE_DEFAULTS.cameras">{{
          t('webPage.field.cameras')
        }}</FieldHelp></label
      >
      <label class="checkbox-row" :title="whyNoMap"
        ><input
          v-model="settings.background"
          type="checkbox"
          class="checkbox"
          :disabled="!!whyNoMap"
          :title="whyNoMap"
        />
        <FieldHelp
          op="web-page"
          param="background"
          :value="settings.background"
          :default-value="WEB_PAGE_DEFAULTS.background"
          >{{ t('webPage.field.background') }}</FieldHelp
        ></label
      >
      <label class="checkbox-row"
        ><input v-model="settings.madeWith" type="checkbox" class="checkbox" /> {{ t('webPage.field.madeWith') }}</label
      >
      <FileNameField v-model="settings.fileName" :default-name="defaultName" />
    </SettingsStep>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked" @click="run">
        {{ t('webPage.run') }}
      </button>
    </template>
  </ModalShell>
</template>
