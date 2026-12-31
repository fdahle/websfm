<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { t } from '../../composables/useI18n.js'
import { computed, defineAsyncComponent, ref, toRaw, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useExternalStore } from '../../stores/useExternalStore.js'
import { useFootprintsStore } from '../../stores/useFootprintsStore.js'
import { useGcpsStore } from '../../stores/useGcpsStore.js'
import { useImagesStore } from '../../stores/useImagesStore.js'
import { usePosesStore } from '../../stores/usePosesStore.js'
import { useProjectsStore } from '../../stores/useProjectsStore.js'
import { useReconstructionStore } from '../../stores/useReconstructionStore.js'
import { useSensorsStore } from '../../stores/useSensorsStore.js'
import { useVectors3dStore } from '../../stores/useVectors3dStore.js'
import { useModalsStore } from '../../stores/useModalsStore.js'
import { useImageViewSettings } from '../../composables/useImageViewSettings.js'
import { useTabDrag } from '../../composables/useTabDrag.js'
import { useTheme } from '../../composables/useTheme.js'
import { afterRun, commandWaitsForRun } from '../../composables/useRunLock.js'
import { imageResidualVectors } from '../../core/eval/imageStats.js'
import { normalizeOrientation } from '../../core/products/orientation.js'
import { makeCanonicalToScan, makeFrameModelResolver } from '../../core/sfm/displayFrame.js'
import { estimateUpFromCameras } from '../../core/sfm/geometry.js'
import { useAppContext } from '../../appContext.js'
import ViewerImage from '../viewers/ViewerImage.vue'
import Digitize3dToolbox from '../viewers/Digitize3dToolbox.vue'
import ViewerGcp from '../viewers/ViewerGcp.vue'
import RegionToolbox from '../viewers/RegionToolbox.vue'
import OrientToolbox from '../viewers/OrientToolbox.vue'
import AlignPairsToolbox from '../viewers/AlignPairsToolbox.vue'
import ScaleBarMarkingToolbox from '../viewers/ScaleBarMarkingToolbox.vue'
import TabContextMenu from './TabContextMenu.vue'
const ProductViewer = defineAsyncComponent(() => import('../viewers/ProductViewer.vue'))
const ViewerMap = defineAsyncComponent(() => import('../viewers/ViewerMap.vue'))
const Viewer3D = defineAsyncComponent(() => import('../viewers/Viewer3D.vue'))

// The workspace, lifted out of App.vue: the tab strip and the viewer behind each
// tab — the 3D view with its tool toolboxes, the map, image, GCP and raster
// viewers. App owns the viewer refs (the command dispatch drives the viewers
// through them); this sets them as the viewers mount.
const imagesStore = useImagesStore()
const { images, selectedId } = storeToRefs(imagesStore)
const { imageById, selectImage, paintMask, clearMask, updateDepth } = imagesStore
const { gcps } = storeToRefs(useGcpsStore())
const { poses } = storeToRefs(usePosesStore())
const { sensors } = storeToRefs(useSensorsStore())
const { footprintPolygons: mapFootprints } = storeToRefs(useFootprintsStore())
const { currentCrs, currentSceneType } = storeToRefs(useProjectsStore())
const reconstructionStore = useReconstructionStore()
const { clouds, sparseCameras, georef } = storeToRefs(reconstructionStore)
const vectors3d = useVectors3dStore()
const externalStore = useExternalStore()
const { sources: rasterSources } = storeToRefs(externalStore)
const { rasterById, ensureRasterLoaded } = externalStore
const { theme } = useTheme()
const { imageViewPrefs, patchImageView, showKeypointsFor } = useImageViewSettings()
const {
  tabs,
  activeTabId,
  activeTab,
  activateTab,
  moveTab,
  openImageTab,
  closeTab,
  closeAllTabs,
  closeOtherTabs,
  closeTabsToLeft,
  closeTabsToRight,
  viewerRef,
  mapViewerRef,
  imageViewerRefs,
  productViewerRefs,
  handleCommand,
  showCameras,
  showGrid,
  showLegend,
  showFootprints,
  showMapGrid,
  showMapCameras,
  showMapGcps,
  mapLayersPanel,
  selectTool3d,
  measureTool3d,
  progressOpen,
  progressFromTool,
  turntable3d,
  replay3d,
  ortho3d,
  savedViews3d,
  mapGcpEdit,
  rasterGcpEdit,
  mapLayers,
  probeMapLayersAt,
  mapFrame,
  modelCameras,
  modelMarkers,
  mapMeasureTarget,
  mapMeasureTargets,
  setMapMeasureTarget,
  mapNotes,
  alignedUuids,
  hasSparse,
  editableClouds,
  onEditSelection,
  regionEdit,
  regionDraft,
  fitRegionDraft,
  applyRegion,
  removeRegion,
  orientEdit,
  orientDraft,
  orientPicking,
  orientPlanePicks,
  applyOrientation,
  removeOrientation,
  toggleOrientPick,
  orientAutoUp,
  orientCentreOrigin,
  setOrientHeading,
  alignPairs,
  alignReferences,
  applyAlignPairs,
  viewerPickMode,
  onViewerPick,
  viewerMarkers,
  viewerRegionBox,
  viewerRegionStale,
  gcpReport,
  selectedGcpId,
  selectGcp,
  jumpToImage,
  exitGcpEdit,
  scaleSetupMarkerId,
  setGcpGroundPosition,
  addGcpAtCoord,
  pickGcpFromReference,
  assignGcpObservation,
  addGcpAtObservation,
  activeImageGcps,
  activeImageGcpGuides,
  allGcpsBrief,
  digitize3d,
  openLines3dExport,
  confirmRemoveLine3d,
  confirmRemoveVertex3d,
  confirmRemoveGcp,
  confirmRemoveGcpObservation,
  sensorForImage,
  fiducialDisplayForImage,
  markDisplayedFiducial,
} = useAppContext()

// The scale-bar point being marked (useGcpEditing), and the photos it is marked in.
const scaleBarPoint = computed(() => {
  const g = scaleSetupMarkerId.value != null ? gcps.value.find((p) => p.id === scaleSetupMarkerId.value) : null
  return g ? { name: g.name, marked: (g.observations ?? []).map((o) => o.imageName) } : null
})
const modals = useModalsStore()

// What a viewer's menu, keys or marks change waits for a running step and says so
// (useRunLock); its commands that only show or read pass. Painted masks are left out: the
// strokes made before the run are still saved when it closes the mask editor.
const viewerCommand = (id, value) => {
  if (!commandWaitsForRun(id)) handleCommand(id, value)
}
const viewerEdits = {
  setGcpPosition: afterRun(setGcpGroundPosition),
  addGcpAt: afterRun(addGcpAtCoord),
  pickGcp: afterRun(pickGcpFromReference),
  markGcp: afterRun(assignGcpObservation),
  addGcp: afterRun(addGcpAtObservation),
  removeGcp: afterRun(confirmRemoveGcp),
  removeMark: afterRun(confirmRemoveGcpObservation),
  markFiducial: afterRun(markDisplayedFiducial),
  digitize: afterRun(digitize3d.clickPhoto),
}
function backToScaleBars() {
  exitGcpEdit()
  modals.scaleBarsOpen = true
}

const setViewer = (el) => {
  viewerRef.value = el
}
const setMapViewer = (el) => {
  mapViewerRef.value = el
}
// An image tab's viewer, by the photo it shows. Picture ▸ Next swaps the photo in the
// same viewer, so its entry under the photo it showed before goes.
function setImageViewerRef(imageId, el) {
  for (const id of Object.keys(imageViewerRefs))
    if (id !== String(imageId) && el && imageViewerRefs[id] === el) delete imageViewerRefs[id]
  if (el) imageViewerRefs[imageId] = el
  else delete imageViewerRefs[imageId]
}

// The map is a large OpenLayers subtree. Mount it on first use, then retain it so
// pan/zoom/layer state survives subsequent tab switches.
const mapMounted = ref(activeTabId.value === 'map')
watch(activeTabId, (id) => {
  if (id === 'map') mapMounted.value = true
})

// ── Tab drag-reorder + context menu ─────────────────────────────────────────────
const {
  draggedTabId,
  dragOverTabId,
  onTabDragStart,
  onTabDragOver,
  onTabDrop,
  onTabDragEnd,
  tabCtx,
  onTabRightClick,
  closeTabCtx,
  tabCtxHasLeft,
  tabCtxHasRight,
  tabCtxHasOthers,
} = useTabDrag({ tabs, moveTab })

// Per-observation reprojection residual vectors for the active image (WS3 overlay).
// Only computed when the overlay is on and the image is registered — otherwise empty.
const activeImageResiduals = computed(() => {
  if (!imageViewPrefs.value.showResiduals) return []
  const tab = activeTab.value
  if (!tab || tab.type !== 'image') return []
  const img = imageById(tab.imageId)
  const cam = img && reconstructionStore.sparseCameras.get(img.uuid)
  if (!cam) return []
  return imageResidualVectors(
    cam,
    reconstructionStore.mainSparseCloud?.points ?? [],
    img.uuid,
    canonicalToScanFor(img, cam),
  )
})

// The residual overlay draws computed (pinhole-frame) pixels on the RAW image, so it
// has to undo what ingest folded out: the distortion bags and, for a film scan, the
// scan→canonical affine. Returns null when the image needs neither — the common
// EXIF-only digital case, where the overlay is already in the right frame.
function canonicalToScanFor(img, cam) {
  const own = reconstructionStore.mainSparseCloud?.calibration
  const resolve = makeFrameModelResolver({
    calibration: own ? toRaw(own) : null,
    summary: toRaw(reconstructionStore.summary),
    sensors: sensors.value,
  })
  const { dist, selfCal, fiducial, refraction } = resolve(img)
  return makeCanonicalToScan({ K: cam.K, dist, selfCal, fiducial, refraction })
}

// Estimated scene "up" from the reconstruction's camera poses — passed to Viewer3D so
// a dense/mesh cloud (which carries no cameras of its own) still frames level, the
// same way COLMAP/Metashape orient the view (see estimateUpFromCameras). Derived from
// the sparse cameras, so it's stable across sparse↔dense↔mesh selections.
// A user orientation (Orient model) defines up; otherwise it is estimated from the cameras.
const viewerSceneUp = computed(() =>
  reconstructionStore.orientationState.active
    ? normalizeOrientation(reconstructionStore.orientation).up
    : estimateUpFromCameras(sparseCameras.value, {
        aerial: currentSceneType.value === 'aerial',
        // The ground plane says which look is vertical in a mixed TMA block (geometry.js mixedLookUp).
        points: currentSceneType.value === 'aerial' ? (reconstructionStore.mainSparseCloud?.points ?? null) : null,
      }),
)

// Queue layer changes while the 3D tab is hidden. Each cloud has its own GPU
// object; selection no longer replaces the other visible layers.
// While a sparse reconstruction runs, the scene is its model so far (liveSparse),
// alone: the clouds from before are in another frame, and are replaced at the end.
const sceneClouds = computed(() => {
  const live = reconstructionStore.liveSparse
  if (live) {
    return [
      {
        id: 'live-sparse',
        name: 'Reconstructing…',
        kind: 'sparse',
        cameras: live.cameras,
        points: live.points,
        count: live.points.count,
      },
    ]
  }
  return clouds.value.map((c) => ({ ...c }))
})
let scenePending = true
function flushScene() {
  if (!scenePending || !viewerRef.value) return
  scenePending = false
  viewerRef.value.setCloudLayers(sceneClouds.value, { follow: !!reconstructionStore.liveSparse })
}
watch(sceneClouds, () => {
  scenePending = true
  if (activeTabId.value === 'viewer') flushScene()
})
watch(viewerRef, () => {
  scenePending = true
  if (activeTabId.value === 'viewer') flushScene()
})
// One 3D tool at a time (useModelTools closes Region, Orient and Align by point pairs
// among themselves): opening one of those leaves the 3D view's Select and Measure,
// and starting Select or Measure closes them (the Viewer3D handlers in the template).
function closeModelTools() {
  regionEdit.value = false
  orientEdit.value = false
  orientPicking.value = null
  alignPairs.value = null
}
watch(
  () => regionEdit.value || orientEdit.value || !!alignPairs.value,
  (open) => {
    if (open) viewerRef.value?.exitTools?.()
  },
)
// The window stays usable during a run (ProgressModal is not modal), for looking only:
// a tool left open would put its toolbox, and its Delete or Export, within reach, and a
// photo's mask or GCP editing would change what the run reads. A run the selection's own
// toolbox started (Delete, Keep only, Assign class) keeps it open, so its Undo and Redo
// stay at hand.
watch(
  () => progressOpen.value,
  (live) => {
    if (!live || progressFromTool.value) return
    viewerRef.value?.exitTools?.()
    closeModelTools()
    if (imageViewPrefs.value.maskEdit) patchImageView({ maskEdit: false })
    if (imageViewPrefs.value.gcpEdit) exitGcpEdit()
    if (digitize3d.active) digitize3d.stop()
    mapGcpEdit.value = false
    rasterGcpEdit.value = false
  },
)
watch(activeTabId, (id) => {
  if (id === 'viewer') flushScene()
})
</script>

<template>
  <main class="main">
    <div class="tabstrip">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="tab"
        :class="{
          'active': tab.id === activeTabId,
          'dragging': tab.id === draggedTabId,
          'drag-over': tab.id === dragOverTabId && tab.id !== draggedTabId,
        }"
        :draggable="tab.closable"
        :aria-keyshortcuts="tab.closable ? 'Delete' : undefined"
        @keydown.delete="tab.closable && closeTab(tab.id)"
        @click="activateTab(tab.id)"
        @contextmenu="onTabRightClick($event, tab)"
        @dragstart="onTabDragStart($event, tab)"
        @dragover="onTabDragOver($event, tab)"
        @drop="onTabDrop(tab)"
        @dragend="onTabDragEnd"
      >
        <span class="tab-title">{{ tab.title }}</span>
        <span v-if="tab.closable" class="tab-close" :title="t('common.close')" @click.stop="closeTab(tab.id)">×</span>
      </button>
    </div>

    <div class="content" data-run-dock>
      <Viewer3D
        :ref="setViewer"
        v-show="activeTabId === 'viewer'"
        :theme="theme"
        :images="images"
        :show-cameras="showCameras"
        :show-grid="showGrid"
        :show-legend="showLegend"
        :scene-up="viewerSceneUp"
        :frame-signature="reconstructionStore.currentFrameSignature"
        @command="viewerCommand"
        @edit-selection="onEditSelection"
        @select-tool="
          (t) => {
            selectTool3d = t
            if (t) closeModelTools()
          }
        "
        @measure-tool="
          (t) => {
            measureTool3d = t
            if (t) closeModelTools()
          }
        "
        @turntable="
          (on) => {
            turntable3d = on
          }
        "
        @replay="
          (on) => {
            replay3d = on
          }
        "
        @ortho="
          (on) => {
            ortho3d = on
          }
        "
        @saved-views="
          (on) => {
            savedViews3d = on
          }
        "
        :region-box="viewerRegionBox"
        :region-stale="viewerRegionStale"
        :region-edit="regionEdit"
        @region-change="
          (b) => {
            regionDraft = b
          }
        "
        :pick-mode="viewerPickMode"
        :markers="viewerMarkers"
        :lines="digitize3d.lines3dScene"
        @pick="onViewerPick"
      >
        <template #toolbox>
          <RegionToolbox
            v-if="regionEdit"
            v-model="regionDraft"
            :saved-state="
              reconstructionStore.regionState.active ? 'active' : reconstructionStore.region ? 'stale' : 'none'
            "
            :can-fit-dense="editableClouds.some((c) => !c.imported)"
            @fit="fitRegionDraft"
            @apply="applyRegion"
            @clear="removeRegion"
            @close="regionEdit = false"
          />
          <OrientToolbox
            v-if="orientEdit"
            :draft="orientDraft"
            :picking="orientPicking"
            :plane-picks="orientPlanePicks.length"
            :saved-state="
              reconstructionStore.orientationState.active
                ? 'active'
                : reconstructionStore.orientation
                  ? 'stale'
                  : 'none'
            "
            :georeferenced="!!georef"
            @pick="toggleOrientPick"
            @auto-up="orientAutoUp"
            @centre-origin="orientCentreOrigin"
            @heading="setOrientHeading"
            @apply="applyOrientation"
            @clear="removeOrientation"
            @close="orientEdit = false"
          />
          <AlignPairsToolbox
            v-if="alignPairs"
            v-model:source-id="alignPairs.sourceId"
            v-model:reference-id="alignPairs.referenceId"
            v-model:allow-scale="alignPairs.allowScale"
            :clouds="editableClouds"
            :references="alignReferences"
            :pairs="alignPairs.pairs"
            @undo="alignPairs.pairs = alignPairs.pairs.slice(0, -1)"
            @clear="alignPairs.pairs = []"
            @apply="applyAlignPairs"
            @close="alignPairs = null"
          />
        </template>
      </Viewer3D>
      <ViewerMap
        v-if="mapMounted"
        :ref="setMapViewer"
        v-show="activeTabId === 'map'"
        v-model:gcp-edit="mapGcpEdit"
        :images="images"
        :gcps="gcps"
        :footprints="mapFootprints"
        :poses="poses"
        :selected-id="selectedId"
        :selected-gcp-id="selectedGcpId"
        :aligned-uuids="alignedUuids"
        :has-sparse="hasSparse"
        :crs="currentCrs"
        :show-footprints="showFootprints"
        :show-grid="showMapGrid"
        :show-cameras="showMapCameras"
        :show-gcps="showMapGcps"
        :show-layers-panel="mapLayersPanel"
        :layers="mapLayers"
        :probe-raster="probeMapLayersAt"
        :model-frame="mapFrame"
        :model-cameras="modelCameras"
        :model-markers="modelMarkers"
        :measure-target="mapMeasureTarget"
        :measure-targets="mapMeasureTargets"
        @measure-target="setMapMeasureTarget"
        :notes="mapNotes"
        :load-raster="ensureRasterLoaded"
        @select="selectImage"
        @open-image="(id) => openImageTab(id)"
        @command="viewerCommand"
        @select-gcp="selectGcp"
        @set-gcp-position="viewerEdits.setGcpPosition"
        @add-gcp-at="viewerEdits.addGcpAt"
        @delete-gcp="viewerEdits.removeGcp"
      />
      <template v-for="tab in tabs" :key="tab.id">
        <ViewerImage
          v-if="tab.type === 'image' && imageById(tab.imageId)"
          v-show="activeTabId === tab.id"
          :ref="(el) => setImageViewerRef(tab.imageId, el)"
          :image="imageById(tab.imageId)"
          :show-keypoints="showKeypointsFor(imageById(tab.imageId))"
          :show-mask="imageViewPrefs.showMask"
          :show-depth="imageViewPrefs.showDepth"
          :show-gcps="imageViewPrefs.showGcps"
          :gcps="activeTabId === tab.id ? activeImageGcps : []"
          :gcp-guides="activeTabId === tab.id ? activeImageGcpGuides : []"
          :show-residuals="imageViewPrefs.showResiduals"
          :residuals="activeTabId === tab.id ? activeImageResiduals : []"
          :all-gcps="allGcpsBrief"
          :selected-gcp-id="selectedGcpId"
          :mask-edit="imageViewPrefs.maskEdit"
          :gcp-edit="imageViewPrefs.gcpEdit"
          :scene-type="currentSceneType"
          @exit-mask-edit="patchImageView({ maskEdit: false })"
          @exit-gcp-edit="exitGcpEdit"
          @update-mask="(blob, persist, id) => paintMask(id ?? tab.imageId, blob, persist)"
          @clear-mask="(id) => clearMask(id ?? tab.imageId)"
          @open-masks="(id) => modals.openMaskDialog({ imageIds: [id], scope: 'front' })"
          @update-depth="(blob) => updateDepth(tab.imageId, blob)"
          :is-film="sensorForImage(tab.imageId)?.kind === 'film'"
          :show-fiducials="imageViewPrefs.showFiducials"
          :fiducial-marks="fiducialDisplayForImage(tab.imageId).marks"
          :fiducial-obs="fiducialDisplayForImage(tab.imageId).obs"
          :fiducial-transform="fiducialDisplayForImage(tab.imageId).transform"
          @mark-gcp="(pt) => viewerEdits.markGcp(tab.imageId, imageById(tab.imageId)?.name, pt)"
          @add-gcp="(pt) => viewerEdits.addGcp(tab.imageId, imageById(tab.imageId)?.name, pt)"
          @select-gcp="selectGcp"
          @delete-gcp="viewerEdits.removeGcp"
          @mark-fiducial="(event) => viewerEdits.markFiducial(tab.imageId, event)"
          :digitize="digitize3d.active && activeTabId === tab.id"
          :lines3d="activeTabId === tab.id ? digitize3d.inPhoto : []"
          :line3d-id="digitize3d.lineId"
          :vertex3d-id="digitize3d.vertexId"
          @digitize="viewerEdits.digitize"
        >
          <template #tools>
            <Digitize3dToolbox
              v-if="digitize3d.active && activeTabId === tab.id"
              v-model:show-in3d="digitize3d.showIn3d"
              :lines="digitize3d.lines"
              :line="digitize3d.line"
              :new-kind="digitize3d.newKind"
              :vertices="digitize3d.vertexRows"
              :vertex-id="digitize3d.vertexId"
              :aligned="digitize3d.frontAligned"
              :next-photo="digitize3d.nextPhoto"
              :length="digitize3d.lineLength"
              :can-export="digitize3d.canExport"
              @close="digitize3d.stop()"
              @select-line="digitize3d.selectLine"
              @remove-line="confirmRemoveLine3d"
              @select-vertex="digitize3d.selectVertex"
              @remove-vertex="(id) => confirmRemoveVertex3d({ lineId: digitize3d.lineId, vertexId: id })"
              @new-line="digitize3d.newLine"
              @set-kind="(kind) => vectors3d.setKind(digitize3d.lineId, kind)"
              @next-photo="digitize3d.openNextPhoto"
              @export="openLines3dExport"
            />
          </template>
        </ViewerImage>
        <ViewerGcp
          v-else-if="tab.type === 'gcp'"
          v-show="activeTabId === tab.id"
          :gcp="gcps.find((g) => g.id === tab.gcpId) ?? null"
          :images="images"
          :report="gcpReport.find((r) => r.gcpId === tab.gcpId) ?? null"
          :active="activeTabId === tab.id"
          @jump-to-image="jumpToImage"
          @remove-observation="viewerEdits.removeMark"
          @set-mark="(m) => viewerEdits.markGcp(m.imageId, m.imageName, { gcpId: m.gcpId, px: m.px, py: m.py })"
        />
        <ProductViewer
          v-else-if="tab.type === 'product'"
          v-show="activeTabId === tab.id"
          :ref="
            (el) => {
              if (el) productViewerRefs[tab.id] = el
              else delete productViewerRefs[tab.id]
            }
          "
          :kind="tab.productKind"
          :product="reconstructionStore.productById(tab.productId)"
          :frame-status="reconstructionStore.productFrameStatus(reconstructionStore.productById(tab.productId))"
          @command="viewerCommand"
        />
        <!-- Same viewer, imported raster instead of a computed product. -->
        <ProductViewer
          v-else-if="tab.type === 'raster'"
          v-show="activeTabId === tab.id"
          :ref="
            (el) => {
              if (el) productViewerRefs[tab.id] = el
              else delete productViewerRefs[tab.id]
            }
          "
          :kind="rasterById(tab.rasterId)?.kind ?? 'dem'"
          :product="rasterById(tab.rasterId)"
          :source="rasterSources.get(tab.rasterId) ?? null"
          :selected-gcp="gcps.find((g) => g.id === selectedGcpId) ?? null"
          :gcp-edit="rasterGcpEdit && activeTabId === tab.id"
          :gcps="gcps"
          @command="viewerCommand"
          @pick-gcp="(pick) => viewerEdits.pickGcp(tab.rasterId, pick)"
          @select-gcp="selectGcp"
          @delete-gcp="viewerEdits.removeGcp"
          @exit-gcp-edit="rasterGcpEdit = false"
        />
      </template>

      <!-- A scale-bar point handed from Set Real-World Scale to be marked: over every
           tab, so it shows where marking stands and leads back to the dialog. -->
      <ScaleBarMarkingToolbox
        v-if="scaleBarPoint"
        :name="scaleBarPoint.name"
        :marked="scaleBarPoint.marked"
        :on-photo="activeTab?.type === 'image'"
        @back="backToScaleBars"
        @stop="exitGcpEdit"
      />
    </div>
  </main>

  <!-- Tab context menu (closable tabs only) -->
  <TabContextMenu
    v-if="tabCtx"
    :x="tabCtx.x"
    :y="tabCtx.y"
    :has-others="tabCtxHasOthers"
    :has-left="tabCtxHasLeft"
    :has-right="tabCtxHasRight"
    @close="closeTab(tabCtx.id)"
    @close-others="closeOtherTabs(tabCtx.id)"
    @close-left="closeTabsToLeft(tabCtx.id)"
    @close-right="closeTabsToRight(tabCtx.id)"
    @close-all="closeAllTabs()"
    @dismiss="closeTabCtx"
  />
</template>

<style scoped>
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.tabstrip {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  gap: 1px;
  background: var(--bg);
  border-bottom: 1px solid var(--panel-border);
  overflow-x: auto;
}
.tab {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 200px;
  /* The strip's bottom border makes up the rest of --workspace-bar-height. */
  box-sizing: border-box;
  height: calc(var(--workspace-bar-height) - 1px);
  padding: 0 12px;
  background: var(--panel);
  border: none;
  border-right: 1px solid var(--panel-border);
  color: var(--text-dim);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.tab:hover {
  color: var(--text);
}
.tab.active {
  background: var(--bg);
  color: var(--text);
  box-shadow: inset 0 2px 0 var(--accent);
}
.tab.dragging {
  opacity: 0.45;
}
/* Drop indicator: accent bar on the leading edge of the hovered tab. */
.tab.drag-over {
  box-shadow: inset 3px 0 0 var(--accent);
}
.tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
}
.tab-close {
  font-size: 15px;
  line-height: 1;
  border-radius: 3px;
  padding: 0 3px;
  color: var(--text-dim);
}
.tab-close:hover {
  background: var(--hover-bg);
  color: var(--text);
}
.content {
  flex: 1;
  position: relative;
  min-height: 0;
}
</style>
