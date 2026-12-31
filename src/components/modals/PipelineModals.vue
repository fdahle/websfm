<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { controlReadiness } from '../../core/gcpReadiness.js'
import { computed, defineAsyncComponent, toRaw } from 'vue'
import { storeToRefs } from 'pinia'
import { isGroundControl } from '../../core/io/gcp.js'
import { precisionFromGcp } from '../../core/gcpAccuracy.js'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { useGcpsStore } from '../../stores/useGcpsStore.js'
import { usePosesStore } from '../../stores/usePosesStore.js'
import { useExternalStore } from '../../stores/useExternalStore.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useMeasurementsStore } from '../../stores/useMeasurementsStore.js'
import { useMatchesStore } from '../../stores/useMatchesStore.js'
import { useSensorsStore } from '../../stores/useSensorsStore.js'
import { useFootprintsStore } from '../../stores/useFootprintsStore.js'
import { useVectors3dStore } from '../../stores/useVectors3dStore.js'
import { useAppContext } from '../../appContext.js'
import { tilesSubject } from '../../core/products/tiles3d.js'
import { classEntries } from '../../core/products/cloudStyle.js'
import { regionClassCounts } from '../../core/products/exportFilter.js'
import { findRigs } from '../../core/sensors/rig.js'
import { dlsIrradiance } from '../../core/radiometry/micasense.js'
import AlignIcpModal from './cloud/AlignIcpModal.vue'
import CleanMeshModal from './mesh/CleanMeshModal.vue'
import ClipRasterModal from './products/ClipRasterModal.vue'
import CloudDistanceModal from './cloud/CloudDistanceModal.vue'
import ContoursModal from './products/ContoursModal.vue'
import ReflectanceMapModal from './products/ReflectanceMapModal.vue'
import CoregisterDemModal from './products/CoregisterDemModal.vue'
import CropCloudModal from './cloud/CropCloudModal.vue'
import DecimateMeshModal from './mesh/DecimateMeshModal.vue'
import TextureMeshModal from './mesh/TextureMeshModal.vue'
import DemModal from './products/DemModal.vue'
import DenseModal from './pipeline/DenseModal.vue'
import DepthMapsModal from './pipeline/DepthMapsModal.vue'
import DetectFeaturesModal from './pipeline/DetectFeaturesModal.vue'
import ExportModal from './products/ExportModal.vue'
import FilterCloudModal from './cloud/FilterCloudModal.vue'
import GeoreferenceModal from './georef/GeoreferenceModal.vue'
import GradualSelectionModal from './model/GradualSelectionModal.vue'
import ImageQualityModal from './images/ImageQualityModal.vue'
import ReduceOverlapModal from './images/ReduceOverlapModal.vue'
import DetectTargetsModal from './images/DetectTargetsModal.vue'
import MatchFeaturesModal from './pipeline/MatchFeaturesModal.vue'
import MergeCloudsModal from './cloud/MergeCloudsModal.vue'
import MeshMeasureModal from './mesh/MeshMeasureModal.vue'
import MeshModal from './mesh/MeshModal.vue'
import NormalsModal from './cloud/NormalsModal.vue'
import ClassifyGroundModal from './cloud/ClassifyGroundModal.vue'
import OptimizeCamerasModal from './model/OptimizeCamerasModal.vue'
import OrthoModal from './products/OrthoModal.vue'
import ReconstructModal from './pipeline/ReconstructModal.vue'
import SampleMeshModal from './mesh/SampleMeshModal.vue'
import ScaleBarsModal from './georef/ScaleBarsModal.vue'
import SectionModal from './cloud/SectionModal.vue'
import WebPageModal from './products/WebPageModal.vue'
import SmoothMeshModal from './mesh/SmoothMeshModal.vue'
import TerrainModal from './products/TerrainModal.vue'
import TransformCloudModal from './cloud/TransformCloudModal.vue'
import { extensionBlocker } from '../../core/sfm/extendModel.js'
import { pluralize } from '../../core/textFormat.js'
import { useLog } from '../../composables/useLog.js'
import { useDemCoregistration } from '../../composables/useDemCoregistration.js'
import { isImageEnabled, disabledUuids } from '../../core/imageEnabled.js'
import { smallDetection } from '../../core/stepEffects/match.js'
import { learnedDetector } from '../../core/features/learnedDetectors.js'
import { captureSeconds } from '../../core/sfm/rollingShutter.js'
import { captureDates, texturePixels } from '../../core/products/sharePage.js'
import { rasterUnits } from '../../core/products/rasterUnits.js'
const FindGcpsModal = defineAsyncComponent(() => import('./georef/FindGcpsModal.vue'))

// The pipeline and Tools-tab dialogs, lifted out of App.vue: each opens from a
// command (useCommandDispatch) and hands its settings to useDialogRuns on Run.
const { currentCrs, currentSceneType } = storeToRefs(useProjectsStore())
const reconstructionStore = useReconstructionStore()
const {
  canGeoreference,
  canGeoreferenceGcps,
  clouds,
  crsSuggestion,
  dem,
  demSource,
  groundSource,
  denseSummary,
  depthSummary,
  georef,
  georeferenceBlocker,
  meshSource,
  meshSources,
  ortho,
  orthoSurfaces,
} = storeToRefs(reconstructionStore)
const imagesStore = useImagesStore()
const { images } = storeToRefs(imagesStore)
const { log } = useLog()
// Tools ▸ Images ▾ ▸ Reduce overlap: the dialog chose the photos; disable them.
function onReduceOverlapRun({ disableIds, kept, enabled, coverage }) {
  toolModal.value = null
  imagesStore.setImagesEnabled(disableIds, false)
  log(
    `Reduce overlap: kept ${kept} of ${pluralize(enabled, 'enabled photo')}, every tie point in at least ${pluralize(coverage, 'photo')} (or all that see it); ${pluralize(disableIds.length, 'photo')} disabled`,
    'success',
    'Images',
  )
}
const sensorsStore = useSensorsStore()
const { sensors } = storeToRefs(sensorsStore)
// What Sparse Reconstruction can build on: the usable matched pairs and the images
// they link (the same filter as the store's usableMatchCount).
const { matchStore } = storeToRefs(useMatchesStore())
// Images with a capture time: Sparse Model ▸ Rolling shutter takes the motion from them.
const timedImages = computed(() => images.value.filter((im) => im.meta?.dateTime).length)
// Products ▸ Reflectance map: the project's largest rig, with what calibrates it.
const rigSummary = computed(() => {
  const rig = findRigs(images.value).sort((a, b) => b.captures.length - a.captures.length)[0]
  if (!rig) return null
  const ids = new Set(rig.captures.map((c) => c.id))
  const inRig = images.value.filter((im) => ids.has(im.meta?.band?.captureId))
  return {
    label: rig.label,
    bands: rig.bands.length,
    captures: rig.captures.length,
    panelCaptures: rig.captures.filter((c) => c.panel).length,
    dls: inRig.some((im) => dlsIrradiance(im.meta.band, im.meta.model) != null),
    thermal: rig.bands.some((b) => b.thermal),
  }
})
// Sparse Model ▸ Camera rig: the multispectral rigs among the enabled photos.
const cameraRigs = computed(() =>
  findRigs(images.value.filter(isImageEnabled)).map((r) => ({
    label: r.label,
    bands: r.bands.length,
    captures: r.captures.length,
    reference: r.bands.find((b) => b.reference)?.name ?? '',
  })),
)
const matchedLinks = computed(() => {
  const ids = new Set()
  const off = disabledUuids(images.value)
  let pairs = 0
  for (const e of matchStore.value.values()) {
    if (e.status !== 'done' || e.enabled === false || !(e.inlierCount > 0)) continue
    if (off.has(e.idA) || off.has(e.idB)) continue
    pairs++
    ids.add(e.idA)
    ids.add(e.idB)
  }
  return { images: ids.size, pairs }
})
// What the depth map, dense and texture runs use: the main model's cameras and the saved
// depth maps, less those of disabled images (core/imageEnabled.js), as the runs count them.
const enabledCameras = computed(() => {
  const cams = reconstructionStore.mainSparseCloud?.cameras
  const off = disabledUuids(images.value)
  const total = reconstructionStore.depthMapCount
  if (!off.size) return { cameras: cams?.size ?? 0, maps: total }
  let cameras = 0
  for (const uuid of cams?.keys() ?? []) if (!off.has(uuid)) cameras++
  // The same source as depthMapCount: the resident maps, else the saved index.
  const resident = reconstructionStore.depthMaps
  const uuids = resident.size ? resident.keys() : reconstructionStore.depthMapsMeta.map((m) => m.uuid)
  let offMaps = 0
  for (const uuid of uuids) if (off.has(uuid)) offMaps++
  return { cameras, maps: Math.max(0, total - offMaps) }
})
// Sparse Model ▸ Add to the model: the main model, the images with features it lacks,
// and whether anything was built from its cameras (core/sfm/extendModel.js).
const extendState = computed(() => {
  const model = reconstructionStore.mainSparseCloud
  const cams = model?.cameras
  const newImages = images.value.filter(
    (im) => im.kpStatus === 'done' && im.kpCount > 0 && isImageEnabled(im) && !cams?.has(im.uuid),
  ).length
  return {
    modelCameras: cams?.size ?? 0,
    newImages,
    hasProducts: reconstructionStore.hasSparseProducts(),
    blocker: extensionBlocker(model, newImages),
  }
})
// Keep valid depth maps: each camera's key as a depth run would hand it over, computed
// while the dialog is open and again only when the model, images or frame change.
const depthCameraKeysNow = computed(() => (depthMapsOpen.value ? reconstructionStore.depthCameraKeys() : {}))
// The sidebar's Detect / Match features… on a selection: how many of the images the
// sparse model holds, and how many have keypoints to match.
const detectInModel = computed(() => {
  const ids = new Set(detectOnlyIds.value ?? [])
  const cams = reconstructionStore.mainSparseCloud?.cameras
  return cams ? images.value.filter((im) => ids.has(im.id) && cams.has(im.uuid)).length : 0
})
const matchOnlyCount = computed(() => {
  const ids = new Set(matchOnlyIds.value ?? [])
  return images.value.filter((im) => ids.has(im.id) && im.kpStatus === 'done').length
})
// Detect gaps again at full size: the images it could act on (stepEffects/match.js).
const matchSmallDetection = computed(() => (matchFeaturesOpen.value ? smallDetection(images.value) : undefined))
// Looking for turned photos: learned features only (stores/matching/matchAll.js ▸ turnPossible).
const matchLearnedFeatures = computed(
  () => matchFeaturesOpen.value && images.value.some((im) => im.kpStatus === 'done' && learnedDetector(im.detector)),
)
// Match only new pairs: the pairs with a result, and the images with features in none
// of them (photos added since the last match).
const matchedState = computed(() => {
  const inPair = new Set()
  let pairs = 0
  for (const e of matchStore.value.values()) {
    if (e.status !== 'done') continue
    pairs++
    inPair.add(e.idA)
    inPair.add(e.idB)
  }
  const unpaired = images.value.filter((im) => im.kpStatus === 'done' && im.kpCount > 0 && !inPair.has(im.uuid))
  return { pairs, unpairedImages: unpaired.length }
})
// Crop, filter and classify ground also take a streamed cloud (core/lod/streamed.js):
// crop copies a box out of the octree into a resident cloud (or, inverted, rewrites the
// octree); filter and classify run tile by tile into a new streamed cloud; Align to
// Reference aligns a sample of it and moves every point into a new streamed cloud.
const croppableClouds = computed(() =>
  clouds.value.filter((c) => c.kind === 'dense' && c.count > 0 && (c.pos || c.lod)),
)
const { gcps } = storeToRefs(useGcpsStore())
const { poses } = storeToRefs(usePosesStore())
// Georeference ▸ Hold to a reference DEM: the control that places the model, and where
// the block is (camera positions and GCPs, project CRS) for a Copernicus DEM.
const controlCount = computed(
  () => gcps.value.filter((g) => isGroundControl(g, { precision: precisionFromGcp })).length,
)
const controlNotReady = computed(() => controlReadiness(gcps.value).notReady)
// What Sparse Model holds the block to: ground control and camera positions (EXIF or imported).
const sparseControl = computed(() => ({
  gcps: controlCount.value,
  positions: poses.value.filter((p) => p.enabled !== false && Number.isFinite(p.x) && Number.isFinite(p.y)).length,
}))
const georefPlaces = computed(() =>
  [...poses.value.filter((p) => p.enabled !== false), ...gcps.value]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => [p.x, p.y]),
)
const { orthoRasters: referenceOrthos } = storeToRefs(useExternalStore())
const {
  cropCloudOpen,
  demOpen,
  denseOpen,
  depthMapsOpen,
  detectFeaturesOpen,
  filterCloudOpen,
  filterCloudPreset,
  findGcpsOpen,
  footprintFromPosesOpen,
  georeferenceOpen,
  matchFeaturesOpen,
  detectOnlyIds,
  matchOnlyIds,
  reconstructPrefill,
  mergeCloudsOpen,
  meshOpen,
  orthoOpen,
  reconstructOpen,
  scaleBarsOpen,
  toolModal,
  coregisterInitial,
} = storeToRefs(useModalsStore())
const {
  applyCrsSuggestion,
  closeReconstructModal,
  onDetectTargetsRun,
  detectedImageCount,
  detectedMaxKeypoints,
  editableClouds,
  exportClipped,
  exportContours,
  exportKind,
  exportMeasurementScope,
  exportNameBase,
  exportTargetCloud,
  exportTargetProduct,
  exportTargetVectorSet,
  exportChoices,
  setExportTarget,
  exportTerrain,
  footprintImageCount,
  georeferenceAfterReconstruct,
  matchSummaries,
  measurementExportCrs,
  meshClouds,
  onCropCloudRun,
  onDemRun,
  onDenseRun,
  onDepthMapsRun,
  onDetectRun,
  onExportRun,
  onFilterCloudRun,
  onGeoreferenceRun,
  onGradualSelectionRun,
  onImageQualityEstimate,
  onImageQualityGroup,
  onImageQualityRemove,
  onMatchRun,
  onMergeCloudsRun,
  onMeshRun,
  onOptimizeCamerasRun,
  onOrthoRun,
  onProductToolRun,
  onReflectanceRun,
  onCoregisterRun,
  onReconstructRun,
  onSectionRun,
  onToolEditRun,
  posedImageCount,
  sensorSplits,
  filmGuess,
  startMarkingPoint,
} = useAppContext()
// Is the fitted scale still describing the current model + measurements? Read at
// render time (not cached) because it depends on the marks, which the user edits
// while the app is open. `scaleFitStatus` is the single owner of that rule.
const scaleFitValid = computed(() => reconstructionStore.scaleFitStatus().valid)
// A DEM / ortho's own CRS for the export's reprojection ('' = the local frame, no CRS).
const rasterCrsOf = (r) => (r?.crs && r.crs !== 'local' ? r.crs : '')
// The DEM / ortho a 'dem' / 'ortho' export writes: the one it was opened for, else the main one.
const exportRaster = computed(() =>
  exportKind.value === 'dem'
    ? (exportTargetProduct.value ?? dem.value)
    : exportKind.value === 'ortho'
      ? (exportTargetProduct.value ?? ortho.value)
      : null,
)
// Its full-resolution grid and horizontal unit, for the export's Cell size (a DEM past
// one plane holds its overview as its plane: its full grid is the stored COG's).
const exportRasterGrid = computed(() => {
  const r = exportRaster.value
  if (!r) return null
  const full = exportKind.value === 'dem' && r.cog && r.fullWidth
  return {
    width: full ? r.fullWidth : r.width,
    height: full ? r.fullHeight : r.height,
    gsd: full ? r.fullGsd : r.gsd,
    originX: r.originX,
    originY: r.originY,
    unit: rasterUnits(r).horizontal,
    // An ortho that keeps its source photos can export its seamlines.
    sourceIndex: !!r.sourceLabels,
  }
})
// A tool dialog starts on the cloud/mesh the user has selected, when it fits.
const toolInitialId = computed(() => reconstructionStore.selectedCloudId)
// The mesh a mesh or 3D Tiles export writes: the dialog's Source (useExports picks
// the default and the Source select changes it), else the selected mesh.
const exportMeshCloud = computed(() => {
  const target = exportTargetCloud.value,
    sel = reconstructionStore.selectedCloud
  if (target) return target.kind === 'mesh' ? target : null
  return sel?.kind === 'mesh' ? sel : null
})
// A point-cloud export's Points step: the cloud's classes, and whether the Region cuts it.
const exportPointCloud = computed(() =>
  exportKind.value === 'cloud' ? (exportTargetCloud.value ?? reconstructionStore.selectedCloud ?? null) : null,
)
const exportCloudClasses = computed(() => {
  const c = exportPointCloud.value
  return c && c.kind !== 'mesh' ? classEntries(toRaw(c)).map(({ value, count }) => ({ value, count })) : []
})
const exportRegionState = computed(() => {
  const c = exportPointCloud.value
  if (!c || !reconstructionStore.activeRegion()) return ''
  return c.imported ? 'imported' : 'ok'
})
// The points inside the Region, by class, counted when the dialog opens: the save dialog
// opens right on Run, before any point is read, so an empty export is caught here. A
// cloud made in the project holds its points in memory (an imported one is not cut).
const exportRegionCounts = computed(() => {
  if (exportRegionState.value !== 'ok') return null
  const c = toRaw(exportPointCloud.value)
  const flat =
    c.kind === 'dense'
      ? c.pos
        ? { count: c.count, pos: c.pos, attributes: c.attributes }
        : null
      : (c.points?.flatCopy?.() ?? null)
  return flat ? regionClassCounts(flat, toRaw(reconstructionStore.activeRegion())) : null
})
// What a 3D Tiles export writes, with its size (exports/clouds.js picks it the same way).
const exportTilesSubject = computed(() => {
  if (exportKind.value !== 'tiles3d') return null
  const s = tilesSubject(exportTargetCloud.value ?? reconstructionStore.selectedCloud, reconstructionStore.clouds)
  return s ? { kind: s.kind, count: s.count, streamed: s.streamed, textured: s.textured } : null
})
// The exports of the sparse model (Model JSON, SfM Project, Undistorted Images, Allmaps)
// write the main one: named in the dialog when the project has more than one.
const exportSparseSubject = computed(() =>
  ['model', 'colmap', 'undistorted', 'allmaps'].includes(exportKind.value) &&
  reconstructionStore.clouds.filter((c) => c.kind === 'sparse').length > 1
    ? (reconstructionStore.mainSparseCloud?.name ?? null)
    : null,
)
const measurementsStore = useMeasurementsStore()
// Camera poses / calibration: how many cameras each source of the export has.
const exportSources = computed(() => {
  const estimated = reconstructionStore.mainSparseCloud?.cameras?.size ?? 0
  if (exportKind.value === 'poses') return { imported: poses.value.length, estimated }
  if (exportKind.value === 'sensors') return { entered: sensors.value.length, estimated }
  // Allmaps: the aligned photos, one name to show the IIIF address it gets, and the
  // address the project's last Allmaps export used.
  if (exportKind.value === 'allmaps') {
    const cams = reconstructionStore.mainSparseCloud?.cameras
    const aligned = cams ? images.value.filter((img) => cams.has(img.uuid)) : []
    return { estimated: aligned.length, example: aligned[0]?.name ?? '', iiif: reconstructionStore.iiifImages }
  }
  return {}
})
const footprintsStore = useFootprintsStore()
// Co-register DEM: the DEMs (the main one first), the reference DEMs, the polygon
// layers that can mark stable ground.
const { demRasters: referenceDems, rasters: allReferenceRasters } = storeToRefs(useExternalStore())
const lines3dStore = useVectors3dStore()
const shareVectorLayers = computed(() => [
  ...footprintsStore.sets.filter((s) => !(s.source === 'computed' && s.kind !== 'lines') && s.visible !== false),
  ...(lines3dStore.layerSet ? [lines3dStore.layerSet] : []),
])
// The CRS an export's own coordinates are in ('' for none): 3D lines have the project's
// only through a georeference.
const exportCrs = computed(() => {
  if (exportTargetVectorSet.value?.source === 'digitized' && !lines3dStore.layerSet) return ''
  return currentCrs.value && currentCrs.value !== 'local' ? currentCrs.value : ''
})
const demProducts = computed(() => {
  const all = reconstructionStore.rasterProducts.filter((p) => p.kind === 'dem')
  return [...all.filter((p) => p.id === dem.value?.id), ...all.filter((p) => p.id !== dem.value?.id)]
})
// Clip to polygon's orthophotos, the main one first: those with their GeoTIFF, which the
// clip reads a window of.
const orthoProducts = computed(() => {
  const all = reconstructionStore.rasterProducts.filter((p) => p.kind === 'ortho' && p.cog)
  return [...all.filter((p) => p.id === ortho.value?.id), ...all.filter((p) => p.id !== ortho.value?.id)]
})
// Export ▸ Web Page: the texture pages of each mesh, for the page's size, and the day or days
// the photos were taken, as a suggestion for its date.
const meshTextures = computed(() =>
  Object.fromEntries(
    reconstructionStore.clouds
      .filter((c) => c.texture?.pages?.length)
      .map((c) => [c.id, { pages: c.texture.pages.length, pixels: texturePixels(c.texture.pages) }]),
  ),
)
const captureDays = computed(() => captureDates(images.value.map((img) => captureSeconds(img.meta))))
// A product tool's settings with the DEM or orthophoto its dialog picked (by id).
const withProduct = (settings, id) => ({
  ...settings,
  product: reconstructionStore.rasterProducts.find((p) => p.id === id) ?? null,
})
const polygonLayers = computed(() => footprintsStore.sets.filter((s) => s.kind !== 'lines'))
const { builtIn, removeFromGeoreference } = useDemCoregistration()
const exportingFootprints = computed(
  () => !!exportTargetVectorSet.value && exportTargetVectorSet.value.id === footprintsStore.footprintSet?.id,
)
</script>

<template>
  <Teleport to="body">
    <DetectFeaturesModal
      v-if="detectFeaturesOpen"
      :images="images"
      :only-ids="detectOnlyIds"
      :in-model="detectInModel"
      :scene-type="currentSceneType"
      @close="detectFeaturesOpen = false"
      @run="onDetectRun"
    />
  </Teleport>

  <Teleport to="body">
    <MatchFeaturesModal
      v-if="matchFeaturesOpen"
      :detected-max-keypoints="detectedMaxKeypoints"
      :detected-image-count="detectedImageCount"
      :posed-image-count="posedImageCount"
      :footprint-image-count="footprintImageCount"
      :matched-pairs="matchedState.pairs"
      :unpaired-images="matchedState.unpairedImages"
      :only-ids="matchOnlyIds"
      :only-count="matchOnlyCount"
      :small-detection="matchSmallDetection"
      :learned-features="matchLearnedFeatures"
      @close="matchFeaturesOpen = false"
      @run="onMatchRun"
    />
  </Teleport>

  <Teleport to="body">
    <ReconstructModal
      v-if="reconstructOpen"
      :ground-control-adjustment="georeferenceAfterReconstruct"
      :linked-images="matchedLinks.images"
      :timed-images="timedImages"
      :camera-rigs="cameraRigs"
      :pairs="matchedLinks.pairs"
      :control="sparseControl"
      :sensors="sensors.length"
      :sensor-splits="[...sensorSplits.values()].map((x) => ({ label: x.label, groups: x.groups.length }))"
      :film-guess="filmGuess"
      :model-cameras="extendState.modelCameras"
      :new-images="extendState.newImages"
      :has-products="extendState.hasProducts"
      :extend-blocker="extendState.blocker"
      :prefill="reconstructPrefill"
      @close="closeReconstructModal"
      @run="onReconstructRun"
      @classify-sensors="({ sensorIds, kind }) => sensorsStore.setSensorsKind(sensorIds, kind)"
    />
  </Teleport>

  <Teleport to="body">
    <FindGcpsModal
      v-if="findGcpsOpen"
      :has-relative-ortho="!!ortho"
      :reference-orthos="referenceOrthos"
      @close="findGcpsOpen = false"
      @compute-footprints="footprintFromPosesOpen = true"
    />
  </Teleport>

  <Teleport to="body">
    <GeoreferenceModal
      v-if="georeferenceOpen"
      :can-adjust-with-gcps="canGeoreferenceGcps && canGeoreference"
      :can-transform="canGeoreference"
      :has-matches="matchSummaries.length > 0"
      :control-count="controlCount"
      :control-not-ready="controlNotReady"
      :pose-count="poses.length"
      :project-crs="currentCrs"
      :references="referenceDems"
      :layers="polygonLayers"
      :places="georefPlaces"
      @close="georeferenceOpen = false"
      @run="onGeoreferenceRun"
    />
  </Teleport>

  <Teleport to="body">
    <!-- Scale bars read/write their stores directly (like the Quality hub), so
         this is one MODAL_COMMANDS line plus this block. The one thing it needs
         App.vue for is handing a freshly created marker to the image view. -->
    <ScaleBarsModal
      v-if="scaleBarsOpen"
      @close="scaleBarsOpen = false"
      @mark-point="
        (id) => {
          scaleBarsOpen = false
          startMarkingPoint(id)
        }
      "
    />
  </Teleport>

  <Teleport to="body">
    <WebPageModal
      v-if="exportKind === 'webPage'"
      :orthos="orthoProducts"
      :dems="demProducts"
      :reference-rasters="allReferenceRasters"
      :vector-layers="shareVectorLayers"
      :models="exportChoices"
      :textures="meshTextures"
      :has-georef="!!georef"
      :name-base="exportNameBase"
      :captured="captureDays"
      @close="exportKind = null"
      @run="onExportRun"
    />
    <ExportModal
      v-else-if="exportKind"
      :kind="exportKind"
      :has-georef="!!georef"
      :has-scale="scaleFitValid || georef?.crs === currentCrs"
      :has-orientation="reconstructionStore.orientationState.active"
      :raster-grid="exportRasterGrid"
      :vertical-datum="exportKind === 'dem' ? (exportRaster?.verticalDatum ?? '') : ''"
      :subject="
        exportTargetCloud?.name ??
        exportTargetProduct?.name ??
        (exportingFootprints ? null : exportTargetVectorSet?.name) ??
        exportMeasurementScope?.label ??
        exportSparseSubject ??
        ''
      "
      :textured="!!exportMeshCloud?.texture"
      :measurement-crs="
        exportKind === 'measurements'
          ? (measurementExportCrs(exportMeasurementScope?.ids ?? null, georef?.crs === currentCrs) ?? '')
          : ''
      "
      :raster-crs="exportRaster ? rasterCrsOf(exportRaster) : ''"
      :tiles-subject="exportTilesSubject"
      :name-base="exportNameBase"
      :sources="exportSources"
      :project-crs="exportCrs"
      :footprints="exportingFootprints"
      :choices="exportChoices"
      :target="exportTargetCloud?.id ?? exportTargetProduct?.id ?? ''"
      :cloud-classes="exportCloudClasses"
      :region-state="exportRegionState"
      :region-counts="exportRegionCounts"
      :mesh-triangles="exportKind === 'mesh' ? (exportMeshCloud?.count ?? 0) : 0"
      @target="setExportTarget"
      @close="exportKind = null"
      @run="onExportRun"
    />
  </Teleport>

  <Teleport to="body">
    <DepthMapsModal
      v-if="depthMapsOpen"
      :images="images"
      :registered="enabledCameras.cameras"
      :saved-maps="reconstructionStore.depthMapsMeta"
      :saved-maps-key="reconstructionStore.depthMapsKey"
      :camera-keys="depthCameraKeysNow"
      :region="reconstructionStore.activeRegion()"
      :model="reconstructionStore.mainSparseCloud"
      :scene-type="currentSceneType"
      @close="depthMapsOpen = false"
      @run="onDepthMapsRun"
    />
  </Teleport>

  <Teleport to="body">
    <DenseModal
      v-if="denseOpen"
      :maps="enabledCameras.maps"
      :scene-type="currentSceneType"
      :output="reconstructionStore.outputPlan('dense')"
      @close="denseOpen = false"
      @run="onDenseRun"
    />
  </Teleport>

  <Teleport to="body">
    <DemModal
      v-if="demOpen"
      :can-georeference="canGeoreference"
      :has-scale="scaleFitValid || georef?.crs === currentCrs"
      :georeference-blocker="georeferenceBlocker"
      :crs-suggestion="crsSuggestion"
      @apply-crs-suggestion="applyCrsSuggestion"
      :project-crs="currentCrs"
      :source="demSource"
      :ground-source="groundSource"
      :estimate-size="(s) => reconstructionStore.estimateRasterSize('dem', s)"
      :output="reconstructionStore.outputPlan('dem')"
      @close="demOpen = false"
      @run="onDemRun"
    />
  </Teleport>

  <Teleport to="body">
    <OrthoModal
      v-if="orthoOpen"
      :surfaces="orthoSurfaces"
      :depth-settings="depthSummary?.settings ?? null"
      :can-georeference="canGeoreference"
      :has-scale="scaleFitValid || georef?.crs === currentCrs"
      :dem-unit="dem?.unit ?? null"
      :georeference-blocker="georeferenceBlocker"
      :crs-suggestion="crsSuggestion"
      @apply-crs-suggestion="applyCrsSuggestion"
      :project-crs="currentCrs"
      :estimate-size="(s) => reconstructionStore.estimateRasterSize('ortho', s)"
      :output="reconstructionStore.outputPlan('ortho')"
      @close="orthoOpen = false"
      @run="onOrthoRun"
    />
  </Teleport>

  <Teleport to="body">
    <MeshModal
      v-if="meshOpen"
      :has-dense="clouds.some((c) => c.kind === 'dense' && c.count > 0)"
      :sources="meshSources"
      :default-source-id="meshSource?.id ?? null"
      :output="reconstructionStore.outputPlan('mesh')"
      :depth-basis-of="reconstructionStore.meshDepthInputs"
      :camera-count="enabledCameras.cameras"
      @close="meshOpen = false"
      @run="onMeshRun"
    />
  </Teleport>

  <Teleport to="body">
    <FilterCloudModal
      v-if="filterCloudOpen"
      :clouds="croppableClouds"
      :initial-id="toolInitialId"
      :merge-cell="denseSummary?.mergeCell ?? 0"
      :start-method="filterCloudPreset"
      @close="
        () => {
          filterCloudOpen = false
          filterCloudPreset = null
        }
      "
      @run="onFilterCloudRun"
    />
  </Teleport>

  <Teleport to="body">
    <GradualSelectionModal
      v-if="toolModal === 'gradual-selection' && reconstructionStore.mainSparseCloud"
      :cloud="reconstructionStore.mainSparseCloud"
      @close="toolModal = null"
      @run="onGradualSelectionRun"
    />
  </Teleport>

  <!-- Tools ▸ Point Cloud ▾ / Mesh ▾ / Products ▾ — one shared slot (toolModal). -->
  <Teleport to="body">
    <NormalsModal
      v-if="toolModal === 'estimate-normals'"
      :clouds="editableClouds"
      :initial-id="toolInitialId"
      :cameras="reconstructionStore.mainSparseCloud?.cameras ?? null"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <ClassifyGroundModal
      v-else-if="toolModal === 'classify-ground'"
      :clouds="croppableClouds"
      :initial-id="toolInitialId"
      :frame-signature="reconstructionStore.currentFrameSignature"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <TransformCloudModal
      v-else-if="toolModal === 'transform-cloud'"
      :clouds="croppableClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <AlignIcpModal
      v-else-if="toolModal === 'align-icp'"
      :clouds="croppableClouds"
      :references="[...croppableClouds, ...meshClouds]"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <CloudDistanceModal
      v-else-if="toolModal === 'cloud-distance'"
      :clouds="editableClouds"
      :references="[...croppableClouds, ...meshClouds]"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <SectionModal
      v-else-if="toolModal === 'cloud-section'"
      :clouds="editableClouds"
      :initial-id="toolInitialId"
      :frame-signature="reconstructionStore.currentFrameSignature"
      @close="toolModal = null"
      @run="onSectionRun"
    />
    <CleanMeshModal
      v-else-if="toolModal === 'clean-mesh'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <SmoothMeshModal
      v-else-if="toolModal === 'smooth-mesh'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <DecimateMeshModal
      v-else-if="toolModal === 'decimate-mesh'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <TextureMeshModal
      v-else-if="toolModal === 'texture-mesh'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      :camera-count="enabledCameras.cameras"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <CropCloudModal
      v-else-if="toolModal === 'crop-mesh'"
      mesh
      :clouds="meshClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <SampleMeshModal
      v-else-if="toolModal === 'mesh-to-points'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      @close="toolModal = null"
      @run="onToolEditRun"
    />
    <MeshMeasureModal
      v-else-if="toolModal === 'mesh-measure'"
      :meshes="meshClouds"
      :initial-id="toolInitialId"
      :frame-signature="reconstructionStore.currentFrameSignature"
      @close="toolModal = null"
    />
    <ReflectanceMapModal
      v-else-if="toolModal === 'gen-reflectance'"
      :rig="rigSummary"
      :dem="dem"
      @close="toolModal = null"
      @run="onReflectanceRun"
    />
    <ContoursModal
      v-else-if="toolModal === 'dem-contours'"
      :dems="demProducts"
      @close="toolModal = null"
      @run="(s) => onProductToolRun(exportContours, withProduct(s, s.demId), 'contours')"
    />
    <CoregisterDemModal
      v-else-if="toolModal === 'coregister-dem'"
      :dems="demProducts"
      :references="referenceDems"
      :layers="polygonLayers"
      :initial="coregisterInitial"
      :georef-crs="reconstructionStore.georef?.crs ?? null"
      :current="reconstructionStore.coregistration"
      :built-in="builtIn"
      @close="
        () => {
          toolModal = null
          coregisterInitial = null
        }
      "
      @remove="removeFromGeoreference"
      @run="onCoregisterRun"
    />
    <TerrainModal
      v-else-if="toolModal === 'dem-derivatives'"
      :dems="demProducts"
      @close="toolModal = null"
      @run="(s) => onProductToolRun(exportTerrain, withProduct(s, s.demId), 'terrain')"
    />
    <OptimizeCamerasModal
      v-else-if="toolModal === 'optimize-cameras'"
      :cloud="reconstructionStore.mainSparseCloud"
      :gcp-count="gcps.length"
      @close="toolModal = null"
      @run="onOptimizeCamerasRun"
    />
    <ReduceOverlapModal
      v-else-if="toolModal === 'reduce-overlap'"
      :cloud="reconstructionStore.mainSparseCloud"
      :images="images"
      @close="toolModal = null"
      @run="onReduceOverlapRun"
    />
    <DetectTargetsModal
      v-else-if="toolModal === 'detect-targets'"
      @close="toolModal = null"
      @run="onDetectTargetsRun"
    />
    <ImageQualityModal
      v-else-if="toolModal === 'image-quality'"
      :images="images"
      @close="toolModal = null"
      @estimate="onImageQualityEstimate"
      @group="onImageQualityGroup"
      @remove="onImageQualityRemove"
    />
    <ClipRasterModal
      v-else-if="toolModal === 'clip-raster'"
      :dems="demProducts"
      :orthos="orthoProducts"
      :measurements="measurementsStore.records"
      @close="toolModal = null"
      @run="(s) => onProductToolRun(exportClipped, withProduct(s, s.productId), 'clip')"
    />
  </Teleport>

  <Teleport to="body">
    <CropCloudModal
      v-if="cropCloudOpen"
      :clouds="croppableClouds"
      :initial-id="toolInitialId"
      @close="cropCloudOpen = false"
      @run="onCropCloudRun"
    />
  </Teleport>

  <Teleport to="body">
    <MergeCloudsModal
      v-if="mergeCloudsOpen"
      :clouds="editableClouds"
      :merge-cell="denseSummary?.mergeCell ?? 0"
      @close="mergeCloudsOpen = false"
      @run="onMergeCloudsRun"
    />
  </Teleport>
</template>
