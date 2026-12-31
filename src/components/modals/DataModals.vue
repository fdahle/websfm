<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { gcpsAwaitGeoreference } from '../../core/gcpReadiness.js'
import { computed, defineAsyncComponent, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import { convergencePoint } from '../../core/objectMask.js'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { useGcpsStore } from '../../stores/useGcpsStore.js'
import { useSensorsStore } from '../../stores/useSensorsStore.js'
import { estimatedCalibration } from '../../core/sfm/cameraEstimated.js'
import { DISTORTION_COEFFS } from '../../core/sfm/distortion.js'
import { usePosesStore } from '../../stores/usePosesStore.js'
import { useMatchesStore } from '../../stores/useMatchesStore.js'
import { useExternalStore } from '../../stores/useExternalStore.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useAppContext } from '../../appContext.js'
import { afterRun, commandWaitsForRun } from '../../composables/useRunLock.js'
import AutoMaskModal from './images/AutoMaskModal.vue'
import ReadTextModal from './images/ReadTextModal.vue'
import CameraImportModal from './import/CameraImportModal.vue'
import FiducialImportModal from './import/FiducialImportModal.vue'
import CameraPoseTableModal from './inspect/CameraPoseTableModal.vue'
import CloudSymbologyModal from './cloud/CloudSymbologyModal.vue'
import FiducialCalibrateModal from './images/FiducialCalibrateModal.vue'
import FiducialDetectModal from './images/FiducialDetectModal.vue'
import ReseauModal from './images/ReseauModal.vue'
import PanoramicModal from './images/PanoramicModal.vue'
import FootprintFromPosesModal from './model/FootprintFromPosesModal.vue'
import FootprintImportModal from './import/FootprintImportModal.vue'
import GcpImportModal from './import/GcpImportModal.vue'
import GcpPendingMarksModal from './import/GcpPendingMarksModal.vue'
import GcpTableModal from './inspect/GcpTableModal.vue'
import ImageInfoModal from './inspect/ImageInfoModal.vue'
import ImageTableModal from './inspect/ImageTableModal.vue'
import ImportCloudModal from './import/ImportCloudModal.vue'
import ImportKindModal from './import/ImportKindModal.vue'
import ImportProjectModal from './import/ImportProjectModal.vue'
import ImportRasterModal from './import/ImportRasterModal.vue'
import ImportVideoModal from './import/ImportVideoModal.vue'
import InteropImportModal from './import/InteropImportModal.vue'
import InteropSourceModal from './import/InteropSourceModal.vue'
import FeatureImportModal from './import/FeatureImportModal.vue'
import MetashapeImportModal from './import/MetashapeImportModal.vue'
import MaskManagerModal from './inspect/MaskManagerModal.vue'
import MatchListModal from './inspect/MatchListModal.vue'
import ProductInfoModal from './inspect/ProductInfoModal.vue'
import ProductSymbologyModal from './products/ProductSymbologyModal.vue'
import RasterStyleModal from './products/RasterStyleModal.vue'
import SensorTableModal from './inspect/SensorTableModal.vue'
import SplitSensorModal from './inspect/SplitSensorModal.vue'
const QualityReportModal = defineAsyncComponent(() => import('./eval/QualityReportModal.vue'))
const NoteModal = defineAsyncComponent(() => import('./inspect/NoteModal.vue'))

// The data dialogs, lifted out of App.vue: imports, the image / sensor / GCP /
// pose / match tables, fiducials, symbology and the Quality Report hub.
const { currentCrs, currentSceneType, projects, currentProjectId } = storeToRefs(useProjectsStore())
// Import ▸ Project into this project chooses among the others.
const otherProjects = computed(() => projects.value.filter((p) => p.id !== currentProjectId.value))
const reconstructionStore = useReconstructionStore()
const { cameras, clouds, rasterProducts, sparseCameras, canGeoreferenceGcps, validGeoref } =
  storeToRefs(reconstructionStore)
const { setCloudStyle, setProductStyle } = reconstructionStore
const imagesStore = useImagesStore()
const gcpsStore = useGcpsStore()
const modals = useModalsStore()
const { images, selectedId } = storeToRefs(imagesStore)
const { selectImage } = imagesStore
const { importDefaults: gcpImportDefaults, gcps, pendingMarks } = storeToRefs(useGcpsStore())
const {
  addPoint,
  setGcpAccuracy,
  setGcpAccuracyPreset,
  setGcpName,
  setGcpPosition,
  setGcpVerticalDatum,
  setObservationAccuracy,
} = useGcpsStore()
const { sensors } = storeToRefs(useSensorsStore())
const { applyFilmFormat, assignSensor, setFiducialMarks, splitSensor, toggleSensorFixed, updateSensor, importSensors } =
  useSensorsStore()
// Sensor table ▸ Estimated ▸ Use for next run: the main model's solved calibration for one
// camera group (its focal length, principal point and the lens the model was solved
// with, cameraEstimated.js) becomes that group's starting values. Never automatic: a
// run does not rewrite what the user entered.
async function useModelCalibration(sensorId) {
  const rows = estimatedCalibration({
    cameras: sparseCameras.value,
    images: images.value.filter((im) => im.sensorId === sensorId),
    sensors: sensors.value,
    frameModel: reconstructionStore.frameModelFor,
  })
  const row = rows[0]
  if (!row) return
  const sensor = {
    focal: row.focal,
    focalUnit: 'px',
    cx: row.cx,
    cy: row.cy,
    distortionModel: row.distortionModel,
    // Every term, a missing one as 0: the import keeps a field it is given as null.
    ...Object.fromEntries(DISTORTION_COEFFS.map((k) => [k, row[k] ?? 0])),
  }
  await importSensors([{ sensor, targetId: sensorId }])
}
const { poses } = storeToRefs(usePosesStore())
const { matchStore } = storeToRefs(useMatchesStore())
const { setPairEnabled } = useMatchesStore()
const { hasReferenceDem } = storeToRefs(useExternalStore())
const { setRasterKind, setRasterAccuracy } = useExternalStore()
const {
  autoMaskOpen,
  maskDialogScope,
  readTextOpen,
  cameraImportMode,
  cameraImportName,
  cameraImportOpen,
  metashapeImportData,
  cameraImportText,
  fiducialCalibrateOpen,
  fiducialCalibrateSensorId,
  fiducialDetectOpen,
  fiducialDetectSensorId,
  fiducialImportData,
  footprintFromPosesOpen,
  footprintImportData,
  footprintImportOpen,
  gcpImportCrs,
  gcpImportGeojson,
  gcpImportName,
  gcpImportOpen,
  gcpImportText,
  gcpMarksOpen,
  gcpTableOpen,
  georeferenceOpen,
  imageTableOpen,
  importCloudData,
  importCloudOpen,
  importKindDeclared,
  importKindFile,
  importKindOpen,
  importRasterData,
  importRasterOpen,
  importVideoFile,
  infoImageId,
  infoProduct,
  maskManagerOpen,
  matchListOpen,
  poseTableOpen,
  qualityOpen,
  qualitySection,
  rasterStyleId,
  sensorTableOpen,
  splitSensorId,
  sfmSourceOpen,
  importProjectOpen,
  symbologyCloudId,
  symbologyProductId,
  reseauOpen,
  panoramicOpen,
} = storeToRefs(useModalsStore())

// A mark that newly waits for its photo asks for the choice: after an import, when photos
// arrive, and when a project that holds such marks is opened.
watch(
  () => pendingMarks.value.length,
  (now, before) => {
    if (now > before) gcpMarksOpen.value = true
  },
)

// Masks ▸ Object: whether the sparse model's cameras look at one point, worked out only
// while the dialog is open (core/objectMask.js).
const maskModelPoint = computed(
  () => autoMaskOpen.value && !!convergencePoint([...reconstructionStore.sparseCameras.values()]),
)
const hasPose = (img) => reconstructionStore.sparseCameras.has(img.uuid)
const {
  alignedUuids,
  changeGcpRole,
  checkGcpZAgainstReferenceDem,
  closeSfmImport,
  commitSfmImport,
  convertGcpHeightsTo,
  confirmRemoveGcp,
  confirmRemoveSensor,
  editMask,
  fiducialCalibrateImages,
  fiducialCalibrateSensor,
  fiducialDetectImages,
  fiducialDetectSensor,
  fillGcpZFromReferenceDem,
  gcpReport,
  handleCommand,
  hasSparse,
  matchNodePositions,
  matchSummaries,
  onAutoMaskRun,
  onMaskFilesImport,
  previewAutoMask,
  cancelMaskPreview,
  activeImageTab,
  onCameraImport,
  onMetashapeImport,
  onCloudImport,
  onFootprintFromPoses,
  onFiducialImport,
  onFootprintImport,
  onGcpImport,
  onImportKindChosen,
  onImportSwitchKind,
  onRasterImportAsImage,
  onRasterStyleApply,
  onVideoImport,
  onImportProject,
  openGcpView,
  openImageTab,
  openImageWithResiduals,
  pickInteropSource,
  rasterBeingStyled,
  refreshGcpReport,
  selectGcp,
  selectedGcpId,
  sensorSplits,
  sfmImportSession,
  usedKeysOf,
} = useAppContext()
// Right-click ▸ Note…: the item it was opened on, and where its note is saved.
const noteItem = computed(() => {
  const target = modals.noteTarget
  if (!target) return null
  if (target.kind === 'image') {
    const img = imagesStore.images.find((i) => i.id === target.id)
    return img && { name: img.name, note: img.note ?? '', save: (text) => imagesStore.setImageNote(img.id, text) }
  }
  if (target.kind === 'gcp') {
    const g = gcpsStore.gcps.find((x) => x.id === target.id)
    return g && { name: g.name, note: g.note ?? '', save: (text) => gcpsStore.setGcpNote(g.id, text) }
  }
  const p = reconstructionStore.productById(target.id) ?? clouds.value.find((c) => c.id === target.id)
  return p && { name: p.name, note: p.note ?? '', save: (text) => reconstructionStore.setProductNote(p.id, text) }
})

// Quality Report ▸ Overview: a row's next step. The report closes so the dialog or the
// GCP view it opens is in front.
function runHealthAction(a) {
  if (a.gcp == null && a.command && commandWaitsForRun(a.command)) return
  qualityOpen.value = false
  if (a.gcp != null) openGcpView(a.gcp)
  else if (a.command) handleCommand(a.command)
}
const splitSensorTarget = computed(() => sensors.value.find((s) => s.id === splitSensorId.value) ?? null)
const symbologyProduct = computed(() => rasterProducts.value.find((p) => p.id === symbologyProductId.value) ?? null)
const symbologyCloud = computed(() => clouds.value.find((c) => c.id === symbologyCloudId.value) ?? null)
const infoImage = computed(() => (infoImageId.value ? imagesStore.imageById(infoImageId.value) : null))
</script>

<template>
  <Teleport to="body">
    <InteropSourceModal
      v-if="sfmSourceOpen"
      :kind="typeof sfmSourceOpen === 'string' ? sfmSourceOpen : 'colmap'"
      @close="sfmSourceOpen = false"
      @update:kind="(k) => (sfmSourceOpen = k)"
      @choose="pickInteropSource"
    />
  </Teleport>

  <Teleport to="body">
    <FeatureImportModal />
  </Teleport>

  <Teleport to="body">
    <ImportProjectModal
      v-if="importProjectOpen"
      :projects="otherProjects"
      :has-model="sparseCameras.size > 0"
      @close="importProjectOpen = false"
      @run="onImportProject"
    />
  </Teleport>

  <Teleport to="body">
    <InteropImportModal
      v-if="sfmImportSession"
      :session="sfmImportSession"
      @close="closeSfmImport"
      @run="commitSfmImport"
    />
  </Teleport>

  <Teleport to="body">
    <MetashapeImportModal
      v-if="metashapeImportData"
      :data="metashapeImportData"
      :project-crs="currentCrs"
      :sensors="sensors"
      :images="images"
      :existing-gcps="gcps"
      @close="metashapeImportData = null"
      @import="onMetashapeImport"
    />
  </Teleport>

  <Teleport to="body">
    <GcpImportModal
      v-if="gcpImportOpen"
      :raw-text="gcpImportText"
      :file-name="gcpImportName"
      :project-crs="currentCrs"
      :geojson-gcps="gcpImportGeojson"
      :detected-crs="gcpImportCrs"
      :accuracy-defaults="gcpImportDefaults"
      :existing-gcps="gcps"
      :pending-count="pendingMarks.length"
      :kind-declared="importKindDeclared"
      @close="
        () => {
          gcpImportOpen = false
          gcpImportGeojson = null
          gcpImportText = ''
          gcpImportCrs = null
        }
      "
      @import="onGcpImport"
      @switch-kind="onImportSwitchKind"
      @pick-marks="
        () => {
          gcpImportOpen = false
          gcpMarksOpen = true
        }
      "
    />
  </Teleport>

  <Teleport to="body">
    <GcpPendingMarksModal
      v-if="gcpMarksOpen"
      :marks="pendingMarks"
      @close="gcpMarksOpen = false"
      @assign="({ gcpId, markId, imageId }) => gcpsStore.resolvePendingMark(gcpId, markId, imageId)"
      @discard="({ gcpId, markId }) => gcpsStore.removePendingMark(gcpId, markId)"
    />
  </Teleport>

  <Teleport to="body">
    <ImportKindModal
      v-if="importKindOpen && importKindFile"
      :file-name="importKindFile.name"
      @close="
        () => {
          importKindOpen = false
          importKindFile = null
        }
      "
      @select="onImportKindChosen"
    />
  </Teleport>

  <Teleport to="body">
    <FiducialImportModal
      v-if="fiducialImportData"
      :data="fiducialImportData"
      :images="images"
      :sensors="sensors"
      @close="fiducialImportData = null"
      @import="onFiducialImport"
    />
  </Teleport>

  <Teleport to="body">
    <ImportCloudModal
      v-if="importCloudOpen && importCloudData"
      :data="importCloudData"
      @close="
        () => {
          importCloudOpen = false
          importCloudData = null
        }
      "
      @run="onCloudImport"
    />
  </Teleport>

  <Teleport to="body">
    <ImportVideoModal
      v-if="importVideoFile"
      :key="importVideoFile.name + importVideoFile.size + importVideoFile.lastModified"
      :file="importVideoFile"
      @close="importVideoFile = null"
      @run="onVideoImport"
    />
  </Teleport>

  <Teleport to="body">
    <ImportRasterModal
      v-if="importRasterOpen && importRasterData"
      :data="importRasterData"
      @close="
        () => {
          importRasterOpen = false
          importRasterData = null
        }
      "
      @set-kind="({ id, kind }) => setRasterKind(id, kind)"
      @set-accuracy="({ id, ...v }) => setRasterAccuracy(id, v)"
      @import-as-image="onRasterImportAsImage"
    />
  </Teleport>

  <Teleport to="body">
    <ProductSymbologyModal
      v-if="symbologyProduct"
      :key="symbologyProductId"
      :kind="symbologyProduct.kind"
      :product="symbologyProduct"
      @close="symbologyProductId = null"
      @apply="({ style }) => setProductStyle(symbologyProduct.id, style)"
    />
    <CloudSymbologyModal
      v-if="symbologyCloud"
      :key="symbologyCloud.id"
      :cloud="symbologyCloud"
      :clouds="clouds"
      @close="symbologyCloudId = null"
      @apply="({ id, style }) => setCloudStyle(id, style)"
    />
    <RasterStyleModal
      v-if="rasterBeingStyled"
      :raster="rasterBeingStyled"
      @close="rasterStyleId = null"
      @apply="onRasterStyleApply"
    />
  </Teleport>

  <Teleport to="body">
    <FootprintImportModal
      v-if="footprintImportOpen && footprintImportData"
      :features="footprintImportData.features"
      :property-keys="footprintImportData.propertyKeys"
      :detected-crs="footprintImportData.detectedCrs"
      :file-name="footprintImportData.fileName"
      :project-crs="currentCrs"
      :images="images"
      @close="
        () => {
          footprintImportOpen = false
          footprintImportData = null
        }
      "
      @import="onFootprintImport"
    />
  </Teleport>

  <Teleport to="body">
    <FootprintFromPosesModal
      v-if="footprintFromPosesOpen"
      :poses="poses"
      :sensors="sensors"
      :images="images"
      :project-crs="currentCrs"
      @close="footprintFromPosesOpen = false"
      @run="onFootprintFromPoses"
    />
  </Teleport>

  <Teleport to="body">
    <CameraImportModal
      v-if="cameraImportOpen"
      :raw-text="cameraImportText"
      :file-name="cameraImportName"
      :project-crs="currentCrs"
      :detected-mode="cameraImportMode"
      :kind-declared="importKindDeclared"
      :sensors="sensors"
      :images="images"
      @close="cameraImportOpen = false"
      @import="onCameraImport"
      @switch-kind="onImportSwitchKind"
    />
  </Teleport>

  <Teleport to="body">
    <ImageTableModal
      v-if="imageTableOpen"
      :images="images"
      :sensors="sensors"
      :poses="poses"
      :cameras="cameras"
      :crs="currentCrs"
      :georef-sim="reconstructionStore.validGeoref?.crs === currentCrs ? reconstructionStore.validGeoref.sim : null"
      :selected-id="selectedId"
      @close="imageTableOpen = false"
      @select="selectImage"
      @open="
        (id) => {
          openImageTab(id)
          imageTableOpen = false
        }
      "
      @assign-sensor="({ imageId, sensorId }) => assignSensor(imageId, sensorId)"
      @open-sensor-table="
        () => {
          imageTableOpen = false
          sensorTableOpen = true
        }
      "
    />

    <CameraPoseTableModal v-if="poseTableOpen" :poses="poses" :crs="currentCrs" @close="poseTableOpen = false" />

    <MaskManagerModal v-if="maskManagerOpen" @close="maskManagerOpen = false" @open="editMask" />
    <AutoMaskModal
      v-if="autoMaskOpen"
      :images="images"
      :sensors="sensors"
      :has-text="imagesStore.hasPhotoText"
      :mask-base-of="imagesStore.maskBaseOf"
      :has-mask-paint="imagesStore.hasMaskPaint"
      :plan-import="imagesStore.planMaskImport"
      :initial-scope="maskDialogScope"
      :front-image-id="activeImageTab?.id ?? null"
      :preview="previewAutoMask"
      :cancel-preview="cancelMaskPreview"
      :model-point="maskModelPoint"
      :has-pose="hasPose"
      @close="autoMaskOpen = false"
      @run="onAutoMaskRun"
      @import="onMaskFilesImport"
    />
    <ReadTextModal v-if="readTextOpen" @close="readTextOpen = false" />
  </Teleport>

  <Teleport to="body">
    <SplitSensorModal
      v-if="splitSensorTarget"
      :sensor="splitSensorTarget"
      :images="images"
      :suggestion="sensorSplits.get(splitSensorTarget.id) ?? null"
      @close="splitSensorId = null"
      @split="
        (groups) => {
          splitSensor(splitSensorTarget.id, groups)
          splitSensorId = null
        }
      "
    />
    <SensorTableModal
      v-if="sensorTableOpen"
      :sensors="sensors"
      :images="images"
      :cameras="sparseCameras"
      @close="sensorTableOpen = false"
      @update="({ id, field, value }) => updateSensor(id, field, value)"
      @use-model-calibration="useModelCalibration"
      @apply-film-format="({ id, widthMm, reason }) => applyFilmFormat(id, widthMm, reason)"
      @toggle-fixed="({ id, field }) => toggleSensorFixed(id, field)"
      @set-fiducial-marks="({ id, marks }) => setFiducialMarks(id, marks)"
      @detect-fiducials="
        (id) => {
          fiducialDetectSensorId = id
          fiducialDetectOpen = true
        }
      "
      @calibrate-fiducials="
        (id) => {
          fiducialCalibrateSensorId = id
          fiducialCalibrateOpen = true
        }
      "
      @remove="confirmRemoveSensor"
    />
  </Teleport>

  <Teleport to="body">
    <FiducialCalibrateModal
      v-if="fiducialCalibrateOpen && fiducialCalibrateSensor"
      :sensor="fiducialCalibrateSensor"
      :images="fiducialCalibrateImages"
      @close="fiducialCalibrateOpen = false"
      @detect="
        () => {
          fiducialCalibrateOpen = false
          fiducialDetectSensorId = fiducialCalibrateSensor.id
          fiducialDetectOpen = true
        }
      "
    />
  </Teleport>

  <Teleport to="body">
    <FiducialDetectModal
      v-if="fiducialDetectOpen && fiducialDetectSensor"
      :sensor="fiducialDetectSensor"
      :images="fiducialDetectImages"
      @close="fiducialDetectOpen = false"
      @open-image="
        (id) => {
          openImageTab(id)
          fiducialDetectOpen = false
          sensorTableOpen = false
        }
      "
    />
  </Teleport>

  <Teleport to="body">
    <ReseauModal v-if="reseauOpen" @close="reseauOpen = false" />
    <PanoramicModal v-if="panoramicOpen" @close="panoramicOpen = false" />
  </Teleport>

  <Teleport to="body">
    <GcpTableModal
      v-if="gcpTableOpen"
      :gcps="gcps"
      :crs="currentCrs"
      :report="gcpReport"
      :selected-gcp-id="selectedGcpId"
      :has-reference-dem="hasReferenceDem"
      :scene-type="currentSceneType"
      :awaiting-georeference="
        gcpsAwaitGeoreference({ usable: canGeoreferenceGcps, georefMethod: validGeoref?.method ?? null })
      "
      @georeference="
        () => {
          gcpTableOpen = false
          georeferenceOpen = true
        }
      "
      @fill-z="fillGcpZFromReferenceDem"
      @check-z="checkGcpZAgainstReferenceDem"
      @convert-heights="convertGcpHeightsTo"
      @close="gcpTableOpen = false"
      @remove="confirmRemoveGcp"
      @update-accuracy="({ id, kind, value }) => setGcpAccuracy(id, kind, value)"
      @update-observation-accuracy="
        ({ gcpId, imageId, axis, value }) => setObservationAccuracy(gcpId, imageId, axis, value)
      "
      @update-name="({ id, name }) => setGcpName(id, name)"
      @update-role="changeGcpRole"
      @update-vertical-datum="({ id, verticalDatum }) => setGcpVerticalDatum(id, verticalDatum)"
      @update-accuracy-preset="({ id, preset }) => setGcpAccuracyPreset(id, preset)"
      @update-position="({ id, axis, value }) => setGcpPosition(id, axis, value)"
      @refresh-report="refreshGcpReport"
      @select="selectGcp"
      @add="(role) => addPoint({ role })"
    />
  </Teleport>

  <Teleport to="body">
    <MatchListModal
      v-if="matchListOpen"
      :match-summaries="matchSummaries"
      :images="images"
      :match-store="matchStore"
      :has-sparse="hasSparse"
      :aligned-uuids="alignedUuids"
      :used-keys-of="usedKeysOf"
      :node-positions="matchNodePositions"
      @set-pair-enabled="afterRun(setPairEnabled)"
      @close="matchListOpen = false"
    />
  </Teleport>

  <!-- Evaluate tab: the Quality Report hub (PLAN-eval-quality-hub) -->
  <Teleport to="body">
    <QualityReportModal
      v-if="qualityOpen"
      :section="qualitySection"
      @close="qualityOpen = false"
      @open-image="
        (id) => {
          openImageTab(id)
          qualityOpen = false
        }
      "
      @open-image-residuals="openImageWithResiduals"
      @open-match-list="
        () => {
          qualityOpen = false
          matchListOpen = true
        }
      "
      @action="runHealthAction"
    />
  </Teleport>

  <Teleport to="body">
    <NoteModal
      v-if="noteItem"
      :kind="modals.noteTarget.kind"
      :name="noteItem.name"
      :note="noteItem.note"
      @save="noteItem.save"
      @close="modals.noteTarget = null"
    />
  </Teleport>

  <Teleport to="body">
    <ImageInfoModal v-if="infoImage" :image="infoImage" @close="infoImageId = null" />
    <ProductInfoModal v-if="infoProduct" :target="infoProduct" @close="infoProduct = null" />
  </Teleport>
</template>
