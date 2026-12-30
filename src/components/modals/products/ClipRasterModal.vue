<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import FieldHelp from '../../guide/FieldHelp.vue'
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsGroup from '../ui/SettingsGroup.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import WarnBox from '../ui/WarnBox.vue'
import { useSourcePick, rasterOptionLabel } from '../../../composables/useSourcePick.js'
import SourcePicker from '../ui/SourcePicker.vue'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'
import { measuredOn } from '../../../core/products/measurementRecord.js'
import { polygonsFromGeoJSON, geojsonCrs } from '../../../core/products/rasterClip.js'
import { clipRasterEffects } from '../../../core/stepEffects/clipRaster.js'
import FileNameField from '../ui/FileNameField.vue'
import { defaultExportName } from '../../../core/exportNames.js'
import { useProjectsStore } from '../../../stores/useProjectsStore.js'
import { msg } from '../../../core/i18n/msg.js'
import { t, tx } from '../../../composables/useI18n.js'

// Clip to Polygon (Tools ▸ Products ▾) — export the DEM or orthophoto with every
// pixel outside a polygon set to nodata/transparent, cropped to the polygon
// (core/products/rasterClip.js). The polygon is a saved Area/Volume measurement on
// that product, or a GeoJSON file already in the product's coordinates — nothing is
// reprojected here, so a file in another CRS would clip the wrong place.
const props = defineProps({
  // The project's DEMs and orthophotos, the main one first: Product picks the kind, and
  // the one of that kind under it.
  dems: { type: Array, default: () => [] },
  orthos: { type: Array, default: () => [] },
  // Saved raster measurements (useMeasurementsStore records).
  measurements: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'run'])

const kind = ref(props.dems.length ? 'dem' : 'ortho')
const ofKind = computed(() => (kind.value === 'ortho' ? props.orthos : props.dems))
const { id: productId, item: product } = useSourcePick(ofKind)
const recon = useReconstructionStore()
const candidates = computed(() =>
  props.measurements.filter(
    (m) =>
      (m.kind === 'area' || m.kind === 'volume') &&
      // This product's, by id or, saved earlier on the main one, by its kind.
      measuredOn(m, kind.value, product.value, recon.isMainProduct(product.value)) &&
      (m.world?.length ?? 0) >= 3,
  ),
)
const sourceMode = ref(candidates.value.length ? 'measurement' : 'file')
// Always one of THIS product's measurements (the first, unless the user picked another).
const { id: measurementId } = useSourcePick(candidates)
// The measurements are per product: switching DEM ↔ orthophoto, or to another one,
// re-decides the polygon source from the new product's own, instead of keeping a mode
// with nothing to pick.
watch([kind, productId], () => {
  sourceMode.value = candidates.value.length ? 'measurement' : 'file'
})
const filePolygons = ref(null)
// The file's CRS when it names one or is lon/lat (rasterClip.js geojsonCrs); null = the raster's.
const fileCrs = ref(null)
// The file's line under its picker: a message, or null before a file is chosen.
const fileNote = ref(null)
const compression = ref('deflate')

async function onFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    const json = JSON.parse(await file.text())
    const { polygons, ignored } = polygonsFromGeoJSON(json)
    filePolygons.value = polygons.length ? polygons : null
    fileCrs.value = polygons.length ? geojsonCrs(json, polygons) : null
    fileNote.value = polygons.length
      ? msg('clipRaster.file.read', {
          name: file.name,
          n: polygons.length,
          ignored: ignored || 0,
          crs: fileCrs.value || 'none',
        })
      : msg('clipRaster.file.empty', { name: file.name })
  } catch (err) {
    filePolygons.value = null
    fileNote.value = msg('clipRaster.file.unreadable', { name: file.name, error: err.message })
  }
}

const polygons = computed(() => {
  if (sourceMode.value === 'file') return filePolygons.value
  const m = candidates.value.find((c) => c.id === measurementId.value)
  return m ? [[m.world.map((p) => [p.x, p.y])]] : null
})

// The optional File name, and the name the export gets without one.
const fileName = ref('')
const projects = useProjectsStore()
const defaultName = computed(() =>
  defaultExportName('clip', { base: projects.currentProjectName || 'project', product: kind.value }),
)
// Why a choice or the run button is greyed out.
const noMeasurement = computed(() => (candidates.value.length ? null : t('clipRaster.disabled.noMeasurement')))
const blocked = computed(() =>
  !product.value
    ? t('clipRaster.disabled.noProduct')
    : polygons.value?.length
      ? ''
      : t('clipRaster.disabled.noPolygon'),
)
// What each step does (core/stepEffects/clipRaster.js).
const effects = computed(() =>
  clipRasterEffects(
    { compression: compression.value },
    {
      product: kind.value,
      mode: sourceMode.value,
      measurement: candidates.value.find((c) => c.id === measurementId.value)?.name ?? null,
      polygons: polygons.value?.length ?? 0,
    },
  ),
)

function run() {
  emit('run', {
    fileName: fileName.value,
    kind: kind.value,
    productId: productId.value,
    polygons: JSON.parse(JSON.stringify(polygons.value)),
    polygonsCrs: sourceMode.value === 'file' ? fileCrs.value : null,
    compression: compression.value,
  })
}
</script>

<template>
  <ModalShell :title="t('clipRaster.title')" @close="emit('close')">
    <WarnBox v-if="!dems.length && !orthos.length">{{ t('clipRaster.noProduct') }}</WarnBox>
    <template v-else>
      <SettingsGroup :title="t('common.source')">
        <SettingsField :label="t('clipRaster.product')" label-for="clip-kind">
          <select id="clip-kind" v-model="kind" class="field-select">
            <option value="dem" :disabled="!dems.length" :title="dems.length ? null : t('common.need.dem')">
              {{ t('clipRaster.dem') }}
            </option>
            <option
              value="ortho"
              :disabled="!orthos.length"
              :title="orthos.length ? null : t('clipRaster.disabled.noOrtho')"
            >
              {{ t('clipRaster.ortho') }}
            </option>
          </select>
        </SettingsField>
        <SourcePicker
          v-if="ofKind.length > 1"
          id="clip-src"
          v-model="productId"
          :label="kind === 'ortho' ? t('clipRaster.ortho') : t('clipRaster.dem')"
          :items="ofKind"
          :option-label="rasterOptionLabel"
        />
      </SettingsGroup>
      <SettingsStep step="1" :title="t('clipRaster.step.polygon')" :effect="effects.polygon">
        <SettingsField>
          <template #label
            ><FieldHelp op="clip-raster" param="polygon">{{ t('clipRaster.field.polygon') }}</FieldHelp></template
          >
          <label :title="noMeasurement" class="checkbox-row"
            ><input
              v-model="sourceMode"
              type="radio"
              value="measurement"
              class="checkbox"
              :disabled="!candidates.length"
              :title="noMeasurement"
            />
            {{ t('clipRaster.field.fromMeasurement', { ortho: String(kind === 'ortho') }) }}</label
          >
          <label class="checkbox-row"
            ><input v-model="sourceMode" type="radio" value="file" class="checkbox" />
            {{ t('clipRaster.field.fromFile') }}</label
          >
        </SettingsField>
        <SettingsField
          v-if="sourceMode === 'measurement'"
          :label="t('clipRaster.field.measurement')"
          label-for="clip-m"
          :hint="t('clipRaster.field.measurementHint')"
        >
          <select id="clip-m" v-model="measurementId" class="field-select">
            <option v-for="m in candidates" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </SettingsField>
        <SettingsField v-else :hint="fileNote ? tx(fileNote) : t('clipRaster.field.fileHint')">
          <input type="file" accept=".geojson,.json,application/geo+json" class="field-input" @change="onFile" />
        </SettingsField>
      </SettingsStep>
      <SettingsStep step="2" :title="t('clipRaster.step.save')" :effect="effects.save">
        <SettingsField label-for="clip-comp">
          <template #label
            ><FieldHelp op="clip-raster" param="compression">{{
              t('clipRaster.field.compression')
            }}</FieldHelp></template
          >
          <select id="clip-comp" v-model="compression" class="field-select">
            <option value="deflate">{{ t('clipRaster.field.deflate') }}</option>
            <option value="none">{{ t('clipRaster.field.none') }}</option>
          </select>
        </SettingsField>
        <FileNameField v-model="fileName" :default-name="defaultName" />
      </SettingsStep>
      <p v-if="product?.crs && product.crs !== 'local'" class="field-hint">
        {{ t('clipRaster.crs', { crs: product.crs }) }}
      </p>
    </template>
    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!blocked" :title="blocked || null" @click="run">
        {{ t('clipRaster.run') }}
      </button>
    </template>
  </ModalShell>
</template>
