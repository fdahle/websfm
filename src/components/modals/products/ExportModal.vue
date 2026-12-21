<script setup>
import { checkNumberFields } from '../../../utils/numberFields.js'
import { ref, computed, watch } from 'vue'
import ModalShell from '../ui/ModalShell.vue'
import SettingsField from '../ui/SettingsField.vue'
import SettingsStep from '../ui/SettingsStep.vue'
import ChoiceCards from '../ui/ChoiceCards.vue'
import FieldHelp from '../../guide/FieldHelp.vue'
import { EXPORT_DEFAULTS } from '../../../core/defaults.user.js'
import { MAX_ORTHO_IMAGE_CELLS } from '../../../core/products/exporters.js'
import { defaultTiling, singleTileFits } from '../../../core/products/tiles3d.js'
import { defaultExportName } from '../../../core/exportNames.js'
import FileNameField from '../ui/FileNameField.vue'
import { t } from '../../../composables/useI18n.js'
import { CATALOGS } from '../../../core/i18n/index.js'
import { iiifImageUri, iiifTemplateProblem } from '../../../core/io/allmaps.js'
import { e57CrsProblem } from '../../../core/io/e57Crs.js'
import { keptInRegion } from '../../../core/products/exportFilter.js'
import { exportPointsEffect, exportTrianglesEffect } from '../../../core/stepEffects/export.js'
import ExportGridStep from './ExportGridStep.vue'
import ExportRasterOptions from './ExportRasterOptions.vue'
import ExportSourceGroup from './ExportSourceGroup.vue'
import { useExportRaster } from './exportRaster.js'
import { useReconstructionStore } from '../../../stores/useReconstructionStore.js'

// One reusable export dialog, parameterised by `kind`. It collects a format + a
// few settings and emits them on run; App.vue maps the result to the right
// exporter.
const props = defineProps({
  kind: { type: String, required: true },
  // A georef fit exists → the cloud export can transform into the project CRS.
  hasGeoref: { type: Boolean, default: false },
  // A valid scale-bar fit exists (and no georeference) → the cloud export can be
  // written in METRES with no CRS. One checkbox covers both, because both answer
  // the same question: "put real units on this file?"
  hasScale: { type: Boolean, default: false },
  // A user orientation (Tools ▸ Model ▾ ▸ Orient model) exists → the export can be
  // levelled, re-origined and turned. Combines with scale; a georeference outranks it.
  hasOrientation: { type: Boolean, default: false },
  // DEM / ortho: the full-resolution grid it was built on, { width, height, gsd, originX,
  // originY, unit } (unit: its CRS's, for the Cell size field), or null. An orthophoto PNG/JPEG is made
  // whole through a canvas, so one beyond MAX_ORTHO_IMAGE_CELLS needs a coarser cell size.
  rasterGrid: { type: Object, default: null },
  // A DEM's height datum (core/verticalDatum.js id; '' = not recorded): the export can
  // convert ellipsoidal and global-geoid heights into another of those.
  verticalDatum: { type: String, default: '' },
  // The one cloud a sidebar "Download…" aimed the dialog at (its name), or '' for
  // the ribbon's "the selected cloud, else the first".
  subject: { type: String, default: '' },
  // The mesh this export writes is textured (Tools ▸ Mesh ▸ Texture): GLB and OBJ can
  // carry the texture; for 3D Tiles, the tile is that mesh.
  textured: { type: Boolean, default: false },
  // Measurements: the CRS a georeferenced GeoJSON would be in, or '' when none of
  // the measurements has one (they are then written in their own frames).
  measurementCrs: { type: String, default: '' },
  // DEM / ortho: the CRS the raster was built in ('' for the local frame), which the
  // GeoTIFF export can reproject into another (core/products/warp.js).
  rasterCrs: { type: String, default: '' },
  // What a 3D Tiles export writes (core/products/tiles3d.js tilesSubject): { kind:
  // 'mesh' | 'cloud', count, streamed, textured }, or null. Sets the tiling default.
  tilesSubject: { type: Object, default: null },
  // What the default file name starts from (useExports exportNameBase): the cloud's
  // or mesh's own export name, a vector layer's, else the project's.
  nameBase: { type: String, default: 'project' },
  // Camera poses / calibration: how many cameras each source has ({ imported,
  // estimated } for poses, { entered, estimated } for calibration). A source with none
  // is offered greyed; the estimated one is the default when the sparse model has any.
  sources: { type: Object, default: () => ({}) },
  // The project CRS ('' for a local frame): poses and vector layers can be converted
  // from it to WGS 84 (GeoJSON, KML).
  projectCrs: { type: String, default: '' },
  // A vector layer export: the image footprints (titled so), not another layer.
  footprints: { type: Boolean, default: false },
  // A cloud, mesh, 3D Tiles, DEM or orthophoto export: every one it could write
  // (useExports exportChoices: { id, name, kind, count, textured, main }), offered in the
  // Source select, and the id of the one it writes.
  choices: { type: Array, default: () => [] },
  target: { type: String, default: '' },
  // A point-cloud export: the cloud's LAS classes ([{ value, count }]), which the Points
  // step can leave out; whether the Region can cut it ('' none set, 'imported' the cloud
  // keeps its own coordinates, 'ok').
  cloudClasses: { type: Array, default: () => [] },
  regionState: { type: String, default: '' },
  // The points inside the Region by class ({ inside, byClass }), or null when not counted.
  regionCounts: { type: Object, default: null },
  // A mesh export: the mesh's triangle count, for the Triangles step.
  meshTriangles: { type: Number, default: 0 },
})

const hasFrame = computed(() => props.hasGeoref || props.hasScale || props.hasOrientation)
const frameLabel = computed(() => {
  if (props.hasGeoref) return t('export.frame.georef')
  if (props.hasScale && props.hasOrientation) return t('export.frame.scaleOrient')
  if (props.hasScale) return t('export.frame.scale')
  return t('export.frame.orient')
})
const emit = defineEmits(['close', 'run', 'target'])

// Per kind, its formats in the order they are offered (the cards). Their words are in the
// catalogue (core/i18n/en/export.js ▸ format.<kind>.<id>): a label, a blurb under it,
// and a hint for the Format step's line when the format needs more; else the kind's.
const FORMATS = {
  cloud: ['ply-binary', 'ply-ascii', 'las', 'las14', 'laz', 'copc', 'e57', 'xyz'],
  mesh: ['ply-binary', 'ply-ascii', 'glb', 'obj', 'stl'],
  model: ['json', 'transforms'],
  colmap: ['workspace', 'database', 'txt', 'bin', 'transforms', 'openmvg', 'nvm', 'metashape'],
  tiles3d: ['tileset'],
  undistorted: ['jpeg', 'png'],
  dem: ['geotiff', 'cog', 'asc', 'png', 'support'],
  measurements: ['csv', 'geojson'],
  ortho: ['geotiff', 'cog', 'png', 'jpeg', 'mbtiles', 'xyz', 'seamlines'],
  poses: ['csv', 'txt', 'geojson'],
  sensors: ['csv', 'txt'],
  cameraFiducials: ['csv', 'txt'],
  imageFiducials: ['csv', 'txt'],
  keypoints: ['json', 'csv'],
  matches: ['json', 'csv'],
  vectors: ['geojson', 'kml', 'gpkg', 'shp', 'dxf'],
  allmaps: ['annotations'],
}
// A catalogue text that only some formats or kinds have: '' where there is none.
const optional = (key, params) => (key in CATALOGS.en ? t(key, params) : '')

// An orthophoto too large for a PNG/JPEG at full resolution: a coarser cell size fits it.
const imageTooLarge = computed(
  () =>
    props.kind === 'ortho' &&
    !!props.rasterGrid &&
    props.rasterGrid.width * props.rasterGrid.height > MAX_ORTHO_IMAGE_CELLS,
)
// Why a format is offered greyed ('' when it is not): KML needs a CRS to convert from.
function unavailable(value) {
  if (props.kind === 'vectors' && value === 'kml' && !props.projectCrs) return t('export.unavailable.needsCrs')
  // Seamlines: only a mosaic keeps which photo coloured each cell.
  if (props.kind === 'ortho' && value === 'seamlines' && props.rasterGrid && !props.rasterGrid.sourceIndex)
    return t('export.unavailable.noSourceIndex')
  return ''
}
const cfg = computed(() => ({
  title: t(`export.title.${props.kind === 'vectors' && props.footprints ? 'footprints' : props.kind}`),
  hint: optional(`export.hint.${props.kind}`),
  formats: (FORMATS[props.kind] ?? []).map((value) => {
    const base = `export.format.${props.kind}.${value}`
    return {
      value,
      label: t(`${base}.label`),
      blurb:
        imageTooLarge.value && (value === 'png' || value === 'jpeg')
          ? t('export.raster.tooLargeBlurb')
          : optional(`${base}.blurb`),
      hint: optional(`${base}.hint`),
      why: unavailable(value),
    }
  }),
}))

// `format` is chosen dynamically per kind; the rest are the single source of truth
// in core/defaults.user.js.
const settings = ref({
  format: (props.kind === 'mesh' && props.textured ? 'glb' : null) ?? cfg.value.formats.find((f) => !f.why)?.value,
  includeImages: false,
  includeTexture: true,
  fileName: '',
  ...EXPORT_DEFAULTS,
  // 3D Tiles: a hierarchy for a big model, one tile for a small one (defaultTiling).
  tiling: EXPORT_DEFAULTS.tiling ?? defaultTiling(props.tilesSubject),
  // Camera poses and calibration: the estimated ones when the sparse model has any.
  poseSource: props.sources.estimated ? 'estimated' : 'imported',
  sensorSource: props.sources.estimated ? 'estimated' : 'entered',
  // Allmaps: the address the project's last export used.
  ...(props.sources.iiif ? { iiifTemplate: props.sources.iiif.template, iiifVersion: props.sources.iiif.version } : {}),
})
// A DEM's or orthophoto's TIFF, compression and grid (exportRaster.js).
const raster = useExportRaster(props, settings)

// Points (a cloud): the classes left out. It starts empty for each cloud, so it is not
// a remembered default; a class the cloud does not have is never left out.
const excludeClasses = ref([])
watch(
  () => props.cloudClasses.map((c) => c.value).join(','),
  () => (excludeClasses.value = excludeClasses.value.filter((v) => props.cloudClasses.some((c) => c.value === v))),
)
function toggleClass(value, on) {
  excludeClasses.value = on ? excludeClasses.value.filter((v) => v !== value) : [...excludeClasses.value, value]
}
// The classes left out as the run takes them: only while their list is shown. A cloud of
// one class shows none, so classes left out of another cloud must not empty it.
const excluded = computed(() => (props.cloudClasses.length > 1 ? excludeClasses.value : []))
const classLabel = (value) => optional(`view3d.select.class.${value}`) || t('export.points.classN', { n: value })
const pointsShown = computed(() => props.kind === 'cloud' && (props.cloudClasses.length > 1 || !!props.regionState))
const regionOn = computed(() => props.regionState === 'ok' && settings.value.insideRegion)
// What the Points step keeps once the Region cuts the cloud (null when not counted).
const keptInside = computed(() =>
  regionOn.value && props.regionCounts ? keptInRegion(props.regionCounts, excluded.value) : null,
)
const pointsEffect = computed(() =>
  pointsShown.value
    ? exportPointsEffect({
        classes: props.cloudClasses,
        excluded: excluded.value,
        inRegion: regionOn.value,
        kept: keptInside.value,
      })
    : '',
)
// Triangles (a mesh): reduced for the file when the target is below the mesh's count.
const meshShown = computed(() => props.kind === 'mesh' && props.meshTriangles > 0)
const reducing = computed(() => {
  const n = settings.value.meshTriangles
  return meshShown.value && Number.isFinite(n) && n > 0 && n < props.meshTriangles
})
const trianglesEffect = computed(() =>
  meshShown.value
    ? exportTrianglesEffect({
        triangles: props.meshTriangles,
        target: settings.value.meshTriangles,
        textured: props.textured,
      })
    : '',
)
const estimatedPoses = computed(() => props.kind === 'poses' && settings.value.poseSource === 'estimated')
// Estimated poses carry each camera's σ from a solve held to its control
// (summary.precision), in the georeference it was solved in; why not, otherwise.
const recon = useReconstructionStore()
const poseAccuracyReason = computed(() => {
  if (!estimatedPoses.value) return null
  if (!recon.summary?.precision?.cameras?.length) return t('export.poses.noPrecision')
  if (!props.hasGeoref || !settings.value.applyGeoref) return t('export.poses.needsGeoref')
  return null
})
// Estimated poses are in the export frame (georeferenced, scaled or oriented) with
// Apply ticked, else in the model frame; imported ones in the project CRS.
const posesCrs = computed(() =>
  !estimatedPoses.value || (props.hasGeoref && settings.value.applyGeoref) ? props.projectCrs : '',
)
const posesFrameHint = computed(() => {
  if (posesCrs.value) return t('export.poses.inCrs', { crs: posesCrs.value })
  if (!estimatedPoses.value) return t('export.poses.asImported')
  if (hasFrame.value && settings.value.applyGeoref)
    return t(props.hasScale ? 'export.poses.metres' : 'export.poses.oriented')
  return t('export.poses.modelFrame')
})
// GeoJSON (and a vector layer's GeoPackage or Shapefile) can be written in WGS 84 when
// the coordinates are in a CRS.
const wgs84Offered = computed(() =>
  props.kind === 'vectors'
    ? ['geojson', 'gpkg', 'shp'].includes(settings.value.format) && !!props.projectCrs
    : settings.value.format === 'geojson' && !!posesCrs.value,
)
const formatHint = computed(() => {
  const f = cfg.value.formats.find((x) => x.value === settings.value.format)
  return f?.hint || cfg.value.hint
})
const tilesMesh = computed(() => props.tilesSubject?.kind === 'mesh')
// One tile cannot hold a streamed cloud or one past the buffer wall.
const singleTileOk = computed(() => !props.tilesSubject || singleTileFits(props.tilesSubject))
const textureFormat = computed(() => settings.value.format === 'glb' || settings.value.format === 'obj')
// Why the texture cannot be written ('' when it can): a reduced mesh's triangles are
// merged, and only GLB and OBJ carry one.
const textureWhy = computed(() =>
  reducing.value ? t('export.mesh.reducedNoTexture') : textureFormat.value ? '' : t('export.mesh.textureFormats'),
)
const textureWritten = computed(() => props.textured && !textureWhy.value && settings.value.includeTexture)

// LAS/LAZ point format 2 always carries RGB (written when the cloud has colour), so
// the colour toggle only steers PLY and XYZ (useExports.js exportCloud).
const isLasFormat = computed(() => settings.value.format === 'las' || settings.value.format === 'laz')

function run() {
  const { format, fileName } = settings.value
  const own = {
    poses: () => ({
      source: settings.value.poseSource,
      orientation: settings.value.poseOrientation,
      accuracy: settings.value.poseAccuracy,
      applyGeoref: settings.value.applyGeoref,
      coords: wgs84Offered.value ? settings.value.geoJsonCoords : 'project',
    }),
    sensors: () => ({ source: settings.value.sensorSource }),
    matches: () => ({ content: settings.value.matchContent }),
    vectors: () => ({ coords: wgs84Offered.value ? settings.value.geoJsonCoords : 'project' }),
    allmaps: () => ({ iiifTemplate: settings.value.iiifTemplate, iiifVersion: settings.value.iiifVersion }),
    cameraFiducials: () => ({}),
    imageFiducials: () => ({}),
    keypoints: () => ({}),
  }[props.kind]
  if (own) {
    emit('run', { format, fileName, ...own() })
    return
  }
  if (props.kind === 'cloud') {
    const { insideRegion, ...rest } = settings.value
    emit('run', {
      ...rest,
      excludeClasses: [...excluded.value],
      insideRegion: regionOn.value && insideRegion,
    })
    return
  }
  // The undistorted exporter takes plain names; the persisted defaults are
  // namespaced so they can't collide with the other kinds' knobs. Mapping here
  // (rather than store-side) keeps one home for the values — see the modal-unit
  // rule in CLAUDE.md.
  if (props.kind === 'undistorted') {
    emit('run', {
      format: settings.value.format,
      fileName: settings.value.fileName,
      mode: settings.value.undistortMode,
      quality: settings.value.undistortQuality,
      maxDim: settings.value.undistortMaxDim,
    })
    return
  }
  // A raster reprojected only when another CRS is picked, and it differs from its own;
  // resampled only when its cell size is another than as built.
  const reproject = raster.reprojecting && raster.outputCrs && raster.outputCrs !== props.rasterCrs
  emit('run', {
    ...settings.value,
    outputCrs: reproject ? raster.outputCrs : null,
    cellSize: raster.cellChanged ? settings.value.cellSize : null,
    heightDatum: raster.datumChanged ? settings.value.heightDatum : null,
  })
}

// The name an export without a typed File name gets (the same function names the file).
const defaultName = computed(() =>
  defaultExportName(props.kind, {
    format: settings.value.format,
    base: props.nameBase,
    crs: raster.reprojecting && raster.outputCrs !== props.rasterCrs ? raster.outputCrs : null,
    source: props.kind === 'poses' ? settings.value.poseSource : settings.value.sensorSource,
    content: settings.value.matchContent,
  }),
)

// The formats as cards: the name, what the file holds under it, or why it is greyed.
const formatCards = computed(() =>
  cfg.value.formats.map((f) => ({
    id: f.value,
    label: f.label,
    blurb: f.why || f.blurb || undefined,
    disabled: !!f.why,
  })),
)

// The steps, as the export applies them: ① the format, ② the kind's own settings (when
// this format has any), ③ a DEM's or orthophoto's coordinate system (GeoTIFF), then the
// file name.
const optionsShown = computed(() => {
  const f = settings.value.format
  switch (props.kind) {
    case 'model':
      return f === 'json'
    case 'colmap':
      return f === 'workspace'
    case 'dem':
      return !raster.regriddedTiff && f !== 'png'
    case 'ortho':
      return raster.isTiff || raster.orthoAlphaApplies || raster.orthoNodataApplies || raster.isWebTiles || f === 'jpeg'
    case 'sensors':
      return settings.value.sensorSource !== 'entered'
    case 'vectors':
      return wgs84Offered.value || !props.projectCrs
    case 'cameraFiducials':
    case 'imageFiducials':
    case 'keypoints':
      return false
    default:
      return true
  }
})
// Allmaps: why the IIIF address cannot name the photos yet ('' when it can), and the
// address the first aligned photo gets.
const iiifProblem = computed(() => {
  if (props.kind !== 'allmaps') return ''
  const problem = iiifTemplateProblem(settings.value.iiifTemplate, props.sources.estimated ?? 0)
  return problem ? t(`export.allmaps.problem.${problem}`) : ''
})
const iiifExample = computed(() =>
  props.sources.example
    ? t('export.allmaps.example', {
        name: props.sources.example,
        uri: iiifImageUri(settings.value.iiifTemplate, props.sources.example),
      })
    : '',
)
// The Export button's reason when it cannot run.
// A blank or out-of-range number would reach the file (a NaN no-data value, a zero
// triangle budget): Export waits until the shown fields hold a number in range.
const numbers = computed(() => {
  const s = settings.value
  const k = (key) => ({ key })
  return checkNumberFields(s, {
    downsampleCell: { label: k('export.cloud.voxel.label'), min: 0, when: props.kind === 'cloud' },
    meshTriangles: { label: k('export.mesh.triangles'), min: 0, integer: true, when: meshShown.value },
    tileTriangles: {
      label: k('export.tiles3d.triangles'),
      min: 1000,
      integer: true,
      when: tilesMesh.value && s.tiling === 'lod',
    },
    undistortMaxDim: {
      label: k('export.undistorted.maxDim'),
      min: 0,
      integer: true,
      when: props.kind === 'undistorted',
    },
    nodata: {
      label: k('export.raster.nodata'),
      when: props.kind === 'dem' && s.format !== 'png' && s.format !== 'support' && !raster.regriddedTiff,
    },
    cellSize: { label: k('export.raster.cellSize'), min: 0, when: raster.gridShown },
    orthoNodata: { label: k('export.raster.nodata'), min: 0, max: 255, integer: true, when: raster.orthoNodataApplies },
  })
})
// Every class unticked would write an empty file.
const noClassLeft = computed(
  () =>
    pointsShown.value &&
    props.cloudClasses.length > 0 &&
    props.cloudClasses.every((c) => excluded.value.includes(c.value)),
)
// E57 writes metres: not a georeferenced cloud in degrees or feet.
const e57Units = computed(
  () =>
    props.kind === 'cloud' &&
    settings.value.format === 'e57' &&
    props.hasGeoref &&
    settings.value.applyGeoref &&
    !!e57CrsProblem(props.projectCrs),
)
const runBlocked = computed(
  () =>
    iiifProblem.value ||
    (noClassLeft.value && t('export.points.noClass')) ||
    (keptInside.value === 0 && t('export.points.regionEmpty')) ||
    (e57Units.value && t('export.cloud.e57Units')) ||
    (numbers.value.valid && raster.gridProblem) ||
    (numbers.value.valid
      ? null
      : t('common.invalidNumbers', {
          fields: [...new Set(numbers.value.invalid.map((x) => x.label.key))].map((key) => ({ key })),
        })),
)

const optionsTitle = computed(() => optional(`export.step.options.${props.kind}`) || t('export.step.options.other'))
const stepNo = computed(() => {
  let n = 1
  const points = pointsShown.value ? ++n : 0
  const triangles = meshShown.value ? ++n : 0
  const options = optionsShown.value ? ++n : 0
  const grid = raster.gridShown ? ++n : 0
  return { points, triangles, options, grid, file: n + 1 }
})
const hasSource = computed(
  () => hasChoices.value || !!props.subject || props.kind === 'poses' || props.kind === 'sensors',
)
// A Source select (in place of the subject line) for the kinds with several to choose from.
const hasChoices = computed(() => props.choices.length > 0)
// Another source can change what the dialog offers: a textured mesh starts on GLB, a
// 3D Tiles subject on its own tiling, a raster's reprojection on its own CRS.
watch(
  () => props.textured,
  (textured) => {
    if (props.kind === 'mesh' && textured && !textureFormat.value) settings.value.format = 'glb'
  },
)
watch(
  () => `${props.tilesSubject?.kind}:${props.tilesSubject?.count}`,
  () => {
    if (props.kind === 'tiles3d') settings.value.tiling = EXPORT_DEFAULTS.tiling ?? defaultTiling(props.tilesSubject)
  },
)
// A format the new source cannot take (KML without a project CRS) gives way to the first
// one it can.
watch(
  () => cfg.value.formats.find((f) => f.value === settings.value.format)?.why,
  (why) => {
    if (why) settings.value.format = cfg.value.formats.find((f) => !f.why)?.value
  },
)
</script>

<template>
  <!-- Every export reads the same way, as numbered steps like a Tools dialog: where it
       comes from (Source), ① the Format as cards with what its file holds, ② the kind's
       own settings, ③ a raster's coordinate system, then the File name. -->
  <ModalShell :title="cfg.title" @close="emit('close')">
    <ExportSourceGroup
      v-if="hasSource"
      v-model:settings="settings"
      :kind="kind"
      :choices="choices"
      :target="target"
      :subject="subject"
      :sources="sources"
      @target="(id) => emit('target', id)"
    />

    <SettingsStep step="1" :title="t('export.step.format')" :effect="formatHint">
      <template v-if="kind === 'dem' && settings.format === 'support'" #effect>
        <FieldHelp op="dem" param="supportExport">{{ t('export.supportLayer.label') }}</FieldHelp>{{
          t('export.supportLayer.effect')
        }}
      </template>
      <ChoiceCards
        v-model="settings.format"
        :options="formatCards"
        class="format-cards"
        :aria-label="t('export.step.format')"
      />
    </SettingsStep>

    <SettingsStep v-if="pointsShown" :step="stepNo.points" :title="t('export.step.points')" :effect="pointsEffect">
      <div v-if="cloudClasses.length > 1" class="class-list" role="group" :aria-label="t('export.points.classesLabel')">
        <p class="field-hint">
          <FieldHelp op="export-point-cloud" param="exportClasses">{{ t('export.points.classesLabel') }}</FieldHelp>
        </p>
        <label v-for="c in cloudClasses" :key="c.value" class="checkbox-row">
          <input
            type="checkbox"
            class="checkbox"
            :checked="!excludeClasses.includes(c.value)"
            @change="(e) => toggleClass(c.value, e.target.checked)"
          />
          {{ t('export.points.classItem', { label: classLabel(c.value), n: c.count }) }}
        </label>
      </div>
      <label
        v-if="regionState"
        class="checkbox-row"
        :title="regionState === 'imported' ? t('export.points.regionImported') : null"
      >
        <input
          type="checkbox"
          class="checkbox"
          v-model="settings.insideRegion"
          :disabled="regionState !== 'ok'"
          :title="regionState === 'imported' ? t('export.points.regionImported') : null"
        />
        <FieldHelp
          op="export-point-cloud"
          param="insideRegion"
          :value="settings.insideRegion"
          :default-value="EXPORT_DEFAULTS.insideRegion"
          >{{ t('export.points.inside') }}</FieldHelp
        >
      </label>
    </SettingsStep>

    <SettingsStep
      v-if="meshShown"
      :step="stepNo.triangles"
      :title="t('export.step.triangles')"
      :effect="trianglesEffect"
    >
      <SettingsField label-for="mtris" :hint="t('export.mesh.trianglesHint')">
        <template #label
          ><FieldHelp
            op="export-mesh"
            param="meshTriangles"
            :value="settings.meshTriangles"
            :default-value="EXPORT_DEFAULTS.meshTriangles"
            >{{ t('export.mesh.triangles') }}</FieldHelp
          ></template
        >
        <input
          id="mtris"
          v-model.number="settings.meshTriangles"
          type="number"
          min="0"
          step="1000"
          class="field-input"
        />
      </SettingsField>
    </SettingsStep>

    <SettingsStep v-if="optionsShown" :step="stepNo.options" :title="optionsTitle">
      <!-- Point cloud -->
      <template v-if="kind === 'cloud'">
        <label :title="isLasFormat ? t('export.cloud.lasAlwaysRgb') : null" class="checkbox-row">
          <input
            type="checkbox"
            v-model="settings.includeColor"
            :disabled="isLasFormat"
            :title="isLasFormat ? t('export.cloud.lasAlwaysRgb') : null"
            class="checkbox"
          />
          {{ t(isLasFormat ? 'export.cloud.lasColours' : 'export.cloud.colours') }}
        </label>
        <label v-if="hasFrame" class="checkbox-row"
          ><input type="checkbox" v-model="settings.applyGeoref" class="checkbox" /> {{ frameLabel }}</label
        >
        <SettingsField
          :label="t('export.cloud.voxel.label')"
          label-for="dscell"
          :hint="
            t(
              hasGeoref
                ? 'export.cloud.voxel.hintGeoref'
                : hasScale
                  ? 'export.cloud.voxel.hintScaled'
                  : 'export.cloud.voxel.hint',
            )
          "
        >
          <input
            id="dscell"
            v-model.number="settings.downsampleCell"
            type="number"
            min="0"
            step="any"
            class="field-input"
          />
        </SettingsField>
        <p class="field-hint">{{ t('export.cloud.attributes') }}</p>
      </template>

      <!-- Mesh -->
      <template v-else-if="kind === 'mesh'">
        <template v-if="textured">
          <label :title="textureWhy || null" class="checkbox-row">
            <input
              type="checkbox"
              v-model="settings.includeTexture"
              :disabled="!!textureWhy"
              :title="textureWhy || null"
              class="checkbox"
            />
            {{ t(textureFormat ? 'export.mesh.texture' : 'export.mesh.textureOnly') }}
          </label>
          <p v-if="textureWritten" class="field-hint">
            {{ t(settings.format === 'glb' ? 'export.mesh.glbTexture' : 'export.mesh.objTexture') }}
          </p>
        </template>
        <label
          :title="settings.format === 'stl' ? t('export.mesh.stlNoColour') : null"
          v-if="!textureWritten"
          class="checkbox-row"
        >
          <input
            type="checkbox"
            v-model="settings.includeColor"
            :disabled="settings.format === 'stl'"
            :title="settings.format === 'stl' ? t('export.mesh.stlNoColour') : null"
            class="checkbox"
          />
          {{ t(settings.format === 'stl' ? 'export.mesh.stlColours' : 'export.mesh.colours') }}
        </label>
        <label v-if="hasFrame" class="checkbox-row">
          <input type="checkbox" v-model="settings.applyGeoref" class="checkbox" /> {{ frameLabel }}
        </label>
      </template>

      <!-- Model JSON -->
      <template v-else-if="kind === 'model'">
        <label v-if="settings.format === 'json'" class="checkbox-row">
          <input type="checkbox" v-model="settings.includeTracks" class="checkbox" /> {{ t('export.model.tracks') }}
        </label>
      </template>

      <!-- COLMAP model -->
      <template v-else-if="kind === 'colmap'">
        <label v-if="settings.format === 'workspace'" class="checkbox-row">
          <input type="checkbox" v-model="settings.includeImages" class="checkbox" /> {{ t('export.colmap.images') }}
        </label>
      </template>

      <!-- 3D Tiles -->
      <template v-else-if="kind === 'tiles3d'">
        <SettingsField
          label-for="tiling"
          :hint="
            t(
              settings.tiling === 'lod'
                ? tilesMesh
                  ? 'export.tiles3d.lodMesh'
                  : 'export.tiles3d.lodCloud'
                : 'export.tiles3d.singleHint',
            )
          "
        >
          <template #label
            ><FieldHelp op="export-3d-tiles" param="tiling">{{ t('export.tiles3d.tiling') }}</FieldHelp></template
          >
          <select id="tiling" v-model="settings.tiling" class="field-input field-select">
            <option value="lod">{{ t('export.tiles3d.lod') }}</option>
            <option
              value="single"
              :disabled="!singleTileOk"
              :title="singleTileOk ? null : t('export.tiles3d.tooLarge')"
            >
              {{ t(singleTileOk ? 'export.tiles3d.single' : 'export.tiles3d.singleTooLarge') }}
            </option>
          </select>
        </SettingsField>
        <SettingsField v-if="tilesMesh && settings.tiling === 'lod'" label-for="tiletris">
          <template #label>
            <FieldHelp
              op="export-3d-tiles"
              param="tileTriangles"
              :value="settings.tileTriangles"
              :default-value="EXPORT_DEFAULTS.tileTriangles"
              >{{ t('export.tiles3d.triangles') }}</FieldHelp
            >
          </template>
          <input
            id="tiletris"
            v-model.number="settings.tileTriangles"
            type="number"
            min="1000"
            step="1024"
            class="field-input"
          />
        </SettingsField>
        <p v-if="textured" class="field-hint">
          {{ t(settings.tiling === 'lod' ? 'export.tiles3d.textureLod' : 'export.tiles3d.textureSingle') }}
        </p>
        <label v-if="!textured || settings.tiling === 'lod'" class="checkbox-row"
          ><input type="checkbox" v-model="settings.includeColor" class="checkbox" />
          {{ t('export.tiles3d.colours') }}</label
        >
        <p v-if="tilesSubject?.streamed" class="field-hint">{{ t('export.tiles3d.streamed') }}</p>
        <p v-else-if="!hasGeoref" class="field-hint warn-hint">{{ t('export.tiles3d.noGeoref') }}</p>
      </template>

      <!-- Undistorted images -->
      <template v-else-if="kind === 'undistorted'">
        <SettingsField label-for="umode" :hint="t('export.undistorted.borderHint')">
          <template #label
            ><FieldHelp op="export-undistorted" param="undistortMode">{{
              t('export.undistorted.border')
            }}</FieldHelp></template
          >
          <select id="umode" v-model="settings.undistortMode" class="field-input field-select">
            <option value="crop">{{ t('export.undistorted.crop') }}</option>
            <option value="full">{{ t('export.undistorted.full') }}</option>
          </select>
        </SettingsField>
        <SettingsField v-if="settings.format === 'jpeg'" label-for="uq">
          <template #label>
            <FieldHelp
              op="export-undistorted"
              param="undistortQuality"
              :value="settings.undistortQuality"
              :default-value="EXPORT_DEFAULTS.undistortQuality"
              >{{ t('export.undistorted.quality', { q: settings.undistortQuality }) }}</FieldHelp
            >
          </template>
          <input
            id="uq"
            v-model.number="settings.undistortQuality"
            type="range"
            min="0.5"
            max="1"
            step="0.01"
            class="field-input range"
          />
        </SettingsField>
        <SettingsField label-for="umax" :hint="t('export.undistorted.maxDimHint')">
          <template #label>
            <FieldHelp
              op="export-undistorted"
              param="undistortMaxDim"
              :value="settings.undistortMaxDim"
              :default-value="EXPORT_DEFAULTS.undistortMaxDim"
              >{{ t('export.undistorted.maxDim') }}</FieldHelp
            >
          </template>
          <input
            id="umax"
            v-model.number="settings.undistortMaxDim"
            type="number"
            min="0"
            step="1"
            class="field-input"
          />
        </SettingsField>
      </template>

      <!-- DEM and orthophoto -->
      <ExportRasterOptions
        v-else-if="kind === 'dem' || kind === 'ortho'"
        v-model:settings="settings"
        :kind="kind"
        :raster="raster"
      />

      <!-- Saved measurements -->
      <template v-else-if="kind === 'measurements'">
        <SettingsField v-if="settings.format === 'geojson' && measurementCrs" label-for="mcoords">
          <template #label
            ><FieldHelp op="dem" param="measurementCoords">{{
              t('export.measurements.coordinates')
            }}</FieldHelp></template
          >
          <select id="mcoords" v-model="settings.measurementCoords" class="field-input field-select">
            <option value="project">{{ t('export.measurements.project', { crs: measurementCrs }) }}</option>
            <option value="wgs84">{{ t('export.measurements.wgs84') }}</option>
          </select>
        </SettingsField>
        <p v-if="settings.format === 'geojson' && !measurementCrs" class="field-hint">
          {{ t('export.measurements.noCrs') }}
        </p>
        <p class="field-hint">{{ t('export.measurements.units') }}</p>
      </template>

      <!-- Camera poses -->
      <template v-else-if="kind === 'poses'">
        <label class="checkbox-row">
          <input type="checkbox" v-model="settings.poseOrientation" class="checkbox" />
          <FieldHelp op="export-camera-poses" param="poseOrientation">{{ t('export.poses.orientation') }}</FieldHelp>
        </label>
        <label :title="poseAccuracyReason" class="checkbox-row">
          <input
            type="checkbox"
            v-model="settings.poseAccuracy"
            :disabled="!!poseAccuracyReason"
            :title="poseAccuracyReason"
            class="checkbox"
          />
          {{ t(estimatedPoses ? 'export.poses.accuraciesEstimated' : 'export.poses.accuracies') }}
        </label>
        <label v-if="estimatedPoses && hasFrame" class="checkbox-row">
          <input type="checkbox" v-model="settings.applyGeoref" class="checkbox" /> {{ frameLabel }}
        </label>
        <SettingsField v-if="wgs84Offered" label-for="pcoords">
          <template #label
            ><FieldHelp op="export-camera-poses" param="geoJsonCoords">{{
              t('export.poses.coordinates')
            }}</FieldHelp></template
          >
          <select id="pcoords" v-model="settings.geoJsonCoords" class="field-input field-select">
            <option value="project">{{ t('export.poses.project', { crs: posesCrs }) }}</option>
            <option value="wgs84">{{ t('export.poses.wgs84') }}</option>
          </select>
        </SettingsField>
        <p class="field-hint">
          {{ posesFrameHint }}
          {{ t(estimatedPoses ? 'export.poses.readBack' : 'export.poses.imported') }}
        </p>
      </template>

      <!-- Calibration -->
      <template v-else-if="kind === 'sensors'">
        <p v-if="settings.sensorSource !== 'entered'" class="field-hint">{{ t('export.sensors.estimated') }}</p>
      </template>

      <!-- Matches -->
      <template v-else-if="kind === 'matches'">
        <SettingsField :label="t('export.matches.content')" label-for="mcontent">
          <select id="mcontent" v-model="settings.matchContent" class="field-input field-select">
            <option value="matches">{{ t('export.matches.matches') }}</option>
            <option value="pairs">{{ t('export.matches.pairs') }}</option>
          </select>
        </SettingsField>
      </template>

      <!-- Allmaps: where the photos are served from -->
      <template v-else-if="kind === 'allmaps'">
        <SettingsField label-for="iiiftpl" :hint="iiifProblem || iiifExample">
          <template #label
            ><FieldHelp op="export-allmaps" param="iiifTemplate">{{ t('export.allmaps.address') }}</FieldHelp></template
          >
          <input
            id="iiiftpl"
            v-model="settings.iiifTemplate"
            type="url"
            spellcheck="false"
            :placeholder="t('export.allmaps.placeholder')"
            class="field-input wide"
          />
        </SettingsField>
        <SettingsField label-for="iiifver">
          <template #label
            ><FieldHelp op="export-allmaps" param="iiifVersion">{{ t('export.allmaps.api') }}</FieldHelp></template
          >
          <select id="iiifver" v-model.number="settings.iiifVersion" class="field-input field-select">
            <option :value="2">{{ t('export.allmaps.version', { v: 2 }) }}</option>
            <option :value="3">{{ t('export.allmaps.version', { v: 3 }) }}</option>
          </select>
        </SettingsField>
        <p class="field-hint">{{ t('export.allmaps.photos', { n: sources.estimated ?? 0 }) }}</p>
      </template>

      <!-- Vector layer (footprints, contours, imported polygons) -->
      <template v-else-if="kind === 'vectors'">
        <SettingsField v-if="wgs84Offered" :label="t('export.vectors.coordinates')" label-for="vcoords">
          <select id="vcoords" v-model="settings.geoJsonCoords" class="field-input field-select">
            <option value="project">{{ t('export.vectors.project', { crs: projectCrs }) }}</option>
            <option value="wgs84">
              {{ t(settings.format === 'geojson' ? 'export.vectors.wgs84' : 'export.vectors.wgs84Crs') }}
            </option>
          </select>
        </SettingsField>
        <p v-if="!projectCrs" class="field-hint">{{ t('export.vectors.noCrs') }}</p>
      </template>
    </SettingsStep>

    <!-- DEM / ortho on another grid (another CRS, another cell size): resampled block by
         block in the export worker. -->
    <ExportGridStep
      v-if="raster.gridShown"
      v-model:settings="settings"
      v-model:output-crs="raster.outputCrs"
      :step="stepNo.grid"
      :kind="kind"
      :raster="raster"
      :raster-crs="rasterCrs"
      :raster-grid="rasterGrid"
      :vertical-datum="verticalDatum"
      :cell-bad="!!numbers.bad.cellSize"
    />

    <SettingsStep :step="stepNo.file" :title="t('export.step.file')">
      <FileNameField v-model="settings.fileName" :default-name="defaultName" />
    </SettingsStep>

    <template #footer>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="btn btn-primary" :disabled="!!runBlocked" :title="runBlocked || null" @click="run">
        {{ t('export.run') }}
      </button>
    </template>
  </ModalShell>
</template>

<style scoped>
.warn-hint {
  color: var(--warn, #b45309);
}
.format-cards.choice-cards {
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
}
.field-input.range {
  width: 100%;
  padding: 0;
}
</style>
