<!-- Part of WebSfM, https://github.com/fdahle/websfm
     Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT -->

<script setup>
import { prefGet, prefSet } from './utils/localPrefs.js'
import { useRebuildOffer } from './composables/useRebuildOutdated.js'
import { flushPersistence, pendingPersistence, persistenceFailures } from './utils/persistence.js'
import { ref, computed, reactive, watch, onMounted, nextTick, defineAsyncComponent } from 'vue'
import { storeToRefs } from 'pinia'
import Ribbon from './components/layout/Ribbon.vue'
import Sidebar from './components/layout/Sidebar.vue'
import WorkspaceView from './components/layout/WorkspaceView.vue'
import { provideSidebar } from './components/layout/sidebar/sidebarContext.js'
import { provideAppContext } from './appContext.js'
import ProjectModals from './components/modals/ProjectModals.vue'
import PipelineModals from './components/modals/PipelineModals.vue'
import DataModals from './components/modals/DataModals.vue'
import ModelDownloadModal from './components/modals/app/ModelDownloadModal.vue'
import DevConsole from './components/layout/DevConsole.vue'
import { assistantOpen } from './composables/useAssistant.js'
import BrowserWarning from './components/layout/BrowserWarning.vue'
import { useStoppedRuns } from './composables/useStoppedRuns.js'
import MobileWarning from './components/layout/MobileWarning.vue'
import ToastStack from './components/layout/ToastStack.vue'
import ImportSummaryCard from './components/layout/ImportSummaryCard.vue'
import UnsavedChangesCard from './components/layout/UnsavedChangesCard.vue'
import UpdatePrompt from './components/layout/UpdatePrompt.vue'

import { useImagesStore } from './stores/useImagesStore.js'
import { useMatchesStore } from './stores/useMatchesStore.js'
import { useTabs } from './composables/useTabs.js'
import { useTabMemory } from './composables/useTabMemory.js'
import { imageListOrder } from './composables/useImageOrder.js'
import { stepImage } from './core/imageOrder.js'
import { useImageViewSettings } from './composables/useImageViewSettings.js'
import { useUiSettings } from './composables/useUiSettings.js'
import { useProjectsStore } from './stores/useProjectsStore.js'
import { useModalsStore } from './stores/useModalsStore.js'
import { useGlossaryStore } from './stores/useGlossaryStore.js'
import { useGuideStore } from './stores/useGuideStore.js'
import { useMapProducts } from './composables/useMapProducts.js'
import { useSidebarResize, useAssistantResize } from './composables/useSidebarResize.js'
import { useImportRouting } from './composables/useImportRouting.js'
import { useExports } from './composables/useExports.js'
import { useConfirmations } from './composables/useConfirmations.js'
import { useProjectLifecycle } from './composables/useProjectLifecycle.js'
import { closeTopModal } from './composables/useModalStack.js'
import { useGcpEditing } from './composables/useGcpEditing.js'
import { useDigitize3d } from './composables/useDigitize3d.js'
import { useModelTools } from './composables/useModelTools.js'
import { useFiducialTools } from './composables/useFiducialTools.js'
import { useRasterTabs } from './composables/useRasterTabs.js'
import { useDialogRuns } from './composables/useDialogRuns.js'
import { dialogRunTitle } from './composables/useDialogBusy.js'
import { useViewState } from './composables/useViewState.js'
import { useCommandDispatch } from './composables/useCommandDispatch.js'
import { bindConsole } from './composables/useCommands.js'
import { usePipelineHost } from './composables/usePipelineHost.js'
import { installScriptApi, tapLog } from './composables/useOperations.js'
import { createScriptProject } from './composables/scriptProject.js'
import { useSidebarActions } from './composables/useSidebarActions.js'
import { afterRun, waitsForRun } from './composables/useRunLock.js'
import { useBeforeUnload } from './composables/useBeforeUnload.js'
import { useRunAttention } from './composables/useRunAttention.js'
import { useProjectPreview } from './composables/useProjectPreview.js'
import { useReconstructionStore } from './stores/useReconstructionStore.js'
import { useExternalStore } from './stores/useExternalStore.js'
import { useGcpsStore } from './stores/useGcpsStore.js'
import { useFootprintsStore } from './stores/useFootprintsStore.js'
import { useSensorsStore } from './stores/useSensorsStore.js'
import { usePosesStore } from './stores/usePosesStore.js'
import './stores/useLogStore.js' // registers the console as a project-scoped store
import * as opfs from './utils/opfs.js'
import { useSfmInterop } from './composables/useSfmInterop.js'
import HelpPopupStack from './components/glossary/HelpPopupStack.vue'
import { matches } from './core/help/shortcuts.js'
import { loadChangelog } from './composables/useWhatsNew.js'
import { isModalOpen, viewerMayHandleKey } from './utils/keyRouting.js'
import { showToast } from './composables/useToasts.js'
import { t } from './composables/useI18n.js'
import { msg } from './core/i18n/msg.js'

// These dialogs pull in large reports, Markdown/KaTeX, or diagnostic code and are
// not needed for the initial workspace. Load them on first open instead of putting
// every optional tool in the entry chunk.
const GlossaryModal = defineAsyncComponent(() => import('./components/glossary/GlossaryModal.vue'))
const GuideModal = defineAsyncComponent(() => import('./components/guide/GuideModal.vue'))
// The assistant's panel loads with its first opening: it is off for most users.
const AssistantPanel = defineAsyncComponent(() => import('./components/layout/AssistantPanel.vue'))

// ── Projects ──────────────────────────────────────────────────────────────────
const projectsStore = useProjectsStore()
const { persistenceAvailable, projects, currentProjectId, currentProjectName, currentSceneType, currentCrs } =
  storeToRefs(projectsStore)
const { setPersistenceAvailable, loadIndex, startProjectSync } = projectsStore

// ── Images ────────────────────────────────────────────────────────────────────
const imagesStore = useImagesStore()
const { images, pendingWorkCount: pendingImageWork } = storeToRefs(imagesStore)
const { imageById, addImages, addFiducialObservations } = imagesStore

// ── Matches ───────────────────────────────────────────────────────────────────
// Project-scoped store; restore/clear run through the project-store registry.
const matchesStore = useMatchesStore()
const { matchStore } = storeToRefs(matchesStore)

// ── Tabs ──────────────────────────────────────────────────────────────────────
const showMap = computed(() => currentSceneType.value !== 'object')

const {
  tabs,
  activeTabId,
  activeTab,
  activeImageTab,
  activeView,
  openTabIds,
  activateTab,
  openImageTab,
  showImageInTab,
  openProductTab,
  openGcpTab,
  openDigitizeTab,
  // Aliased: App.vue wraps this in an `openRasterTab` that also kicks off the
  // lazy plane hydration.
  openRasterTab: openRasterTabRaw,
  closeTabForRaster,
  closeTab,
  closeTabForImage,
  moveTab,
  closeAllTabs,
  closeOtherTabs,
  closeTabsToLeft,
  closeTabsToRight,
  setTabTitle,
  closeProductTabs,
  resetToViewer,
} = useTabs(imageById, showMap)
// Image-view overlay + edit toggles: one global, persisted preference shared by every
// image tab (switching images never changes them), not per-tab state.
const { imageViewPrefs, setImageViewPrefs, patchImageView } = useImageViewSettings()

// The floating bug-report button can be hidden (Settings ▸ General ▸ Notices).
const { showBugButton, openLastProject } = useUiSettings()

// ── Sidebar resize ──────────────────────────────────────────────────────────────
const { sidebarWidth, startSidebarResize } = useSidebarResize()
const { width: assistantWidth, start: startAssistantResize } = useAssistantResize()
// The bug button keeps 40 px from the workspace's right edge: left of the 2D map's credits
// button (ViewerMap.vue), and of the assistant's panel while it is open, whose Send it covered.
const bugButtonRight = computed(() => `${(assistantOpen.value ? assistantWidth.value : 0) + 40}px`)

// ── Reconstruction ────────────────────────────────────────────────────────────
// Project-scoped store; restore/clear run through the project-store registry.
const reconstructionStore = useReconstructionStore()
const {
  clouds,
  selectedCloud,
  mainSparseCloud,
  dem,
  ortho,
  georef,
  summary: reconSummary,
  crsSuggestion,
} = storeToRefs(reconstructionStore)
const {
  importColmapModel,
  importInteropModel,
  importCloud,
  effectiveFrameSpec,
  clearDerived: clearReconstructionDerived,
} = reconstructionStore

async function clearCurrentProjectDerived() {
  await clearReconstructionDerived()
  // Product tabs would otherwise remain open with a now-null backing raster.
  closeProductTabs()
}

// ── External reference data (imported DEMs / orthophotos) ─────────────────────
// Project-scoped; restore/clear run through the project-store registry. Only the
// index is in memory — pixel planes hydrate on first use (useExternalStore).
const externalStore = useExternalStore()
const { pendingWorkCount: pendingRasterWork } = storeToRefs(externalStore)
const { importRaster } = externalStore
// The map's raster layers + status-bar probe: reference rasters and computed
// DEM/ortho alike (CLAUDE.md ▸ useExternalStore, map raster layers).
const {
  mapLayers,
  probeAt: probeMapLayersAt,
  mapMode,
  toggleModelFrame,
  mapFrame,
  modelCameras,
  modelMarkers,
  mapNotes,
  measureTargets: mapMeasureTargets,
  measureTargetId: mapMeasureTargetId,
  setMeasureTarget: setMapMeasureTarget,
  measureTarget: mapMeasureTarget,
} = useMapProducts()

// ── Ground Control Points ───────────────────────────────────────────────────────
const gcpsStore = useGcpsStore()
const { addGcps } = gcpsStore
// Marking, map placement, the accuracy report and the shared selection.
const {
  gcpReport,
  refreshGcpReport,
  selectedGcpId,
  selectGcp,
  changeGcpRole,
  fillGcpZFromReferenceDem,
  checkGcpZAgainstReferenceDem,
  convertGcpHeightsTo,
  assignGcpObservation,
  addGcpAtObservation,
  setGcpGroundPosition,
  addGcpAtCoord,
  pickGcpFromReference,
  startMarkingPoint,
  exitGcpEdit,
  scaleSetupMarkerId,
  jumpToImage,
  openGcpView,
  removeGcpAndCloseTab,
  removeGcpObservation,
  activeImageGcps,
  activeImageGcpGuides,
  allGcpsBrief,
} = useGcpEditing({ activeTab, openImageTab, openGcpTab, closeTab })

// Tools ▸ Measure ▸ Digitize 3D: lines drawn in two photos side by side.
const digitize3d = reactive(useDigitize3d({ activeTab, openDigitizeTab, closeDigitizeTab: () => closeTab('digitize') }))

// Quality Report hub: open on a given section.
function openQuality(section = 'overview') {
  qualitySection.value = section
  qualityOpen.value = true
}
// Ctrl+S: WebSfM saves as it goes, so the key waits for the writes in flight and says
// that all is saved (or that a write failed; the console has why).
async function confirmSaved() {
  if (!projectsStore.currentProjectId) {
    showToast(t('common.save.noProject'), { kind: 'info' })
    return
  }
  try {
    await flushPersistence()
    showToast(t('common.save.saved'))
  } catch {
    showToast(t('common.save.failed'), { kind: 'error' })
  }
}

// Picture ▸ Previous / Next and their keys: the image tab moves to the photo before or
// after it in the image list's order (composables/useImageOrder.js; the store's order
// until the list has drawn), and the list selects it.
function stepImageTab(step) {
  const tab = activeTab.value
  if (tab?.type !== 'image') return
  const order = imageListOrder.value.length ? imageListOrder.value : imagesStore.images.map((i) => i.id)
  const next = stepImage(order, tab.imageId, step)
  if (next == null) return
  showImageInTab(tab.id, next, imageById(next)?.name)
  imagesStore.selectImage(next)
}
// From the hub's Image Errors row → open the image AND enable the residual overlay
// (it's a global toggle, so setting it from here is legitimate — WS3).
function openImageWithResiduals(imageId) {
  if (imageId == null) return
  setImageViewPrefs({ ...imageViewPrefs.value, showResiduals: true })
  openImageTab(imageId)
  qualityOpen.value = false
}

// ── Vector sets (image footprints, contour lines, imported polygon files) ──────────
const footprintsStore = useFootprintsStore()
const { addFootprints, addLines, computeFootprints } = footprintsStore
// ── Sensors (shared intrinsics) ───────────────────────────────────────────────────
// Project-scoped, but restored/cleared manually (must precede images — its EXIF
// auto-grouping watcher reacts to the image list).
const sensorsStore = useSensorsStore()
const { sensors } = storeToRefs(sensorsStore)
const { importSensors, importFiducialMarks } = sensorsStore

// ── Camera poses (extrinsics) ─────────────────────────────────────────────────────
const posesStore = usePosesStore()
const { poses } = storeToRefs(posesStore)
const { addPoses } = posesStore

// ── Modals ────────────────────────────────────────────────────────────────────
const {
  projectSettingsOpen,
  poseTableOpen,
  sensorTableOpen,
  gcpTableOpen,
  footprintFromPosesOpen,
  qualityOpen,
  qualitySection,
  shortcutsOpen,
  reportProblemOpen,
} = storeToRefs(useModalsStore())

const glossaryStore = useGlossaryStore()
const guideStore = useGuideStore()

// Film fiducials: which sensor the Detect / Calibrate dialogs target, and what the
// image view draws and lets the user place.
const {
  fiducialDetectSensor,
  fiducialDetectImages,
  fiducialCalibrateSensor,
  fiducialCalibrateImages,
  filmSensors,
  sensorForImage,
  fiducialDisplayForImage,
  markDisplayedFiducial,
  openFiducialDetect,
  openFiducialCalibrate,
} = useFiducialTools()

// ── Pipeline ──────────────────────────────────────────────────────────────────
// The runs, the state they read, the workflow runner and the console's environment, as
// the bench page builds them too (usePipelineHost.js): with this window's tabs and map,
// and the ribbon's dispatch for a workflow's interactive blocks.
const host = usePipelineHost({
  ui: {
    tabs: { activeTab, activeView },
    filmSensors,
    sensorForImage,
    activeImageGcps,
    mapMode,
    mapMeasureTargets,
  },
  dispatch: (...args) => handleCommand(...args),
})
const {
  progressOpen,
  progressFromTool,
  progressTitle,
  progressCurrent,
  progressTotal,
  progressLabel,
  progressUnit,
  progressPhase,
  progressSteps,
  progressSeen,
  progressFraction,
  progressIndeterminate,
  progressComplete,
  progressCancelling,
  progressPercent,
  lastRun,
  cancelRun,
  runDetect,
  runMatch,
  runReconstruct,
  runComputeDepthMaps,
  runDensify,
  runGenerateDem,
  runGenerateOrtho,
  runGenerateMesh,
  runEditClouds,
  runTextureMesh,
  progress: exportProgress,
} = host.pipeline
// Work in flight (a run's progress modal, or a workflow): open, switch and delete wait.
const isBusy = host.isBusy

// A run a dead tab did not finish: offered again when its project opens.
const { offerStoppedRuns } = useStoppedRuns({
  runs: {
    detect: { start: (settings, opts) => runDetect(settings, opts) },
    match: { start: (settings, opts) => runMatch(settings, opts) },
    depth: { start: (settings, opts) => runComputeDepthMaps(settings, opts) },
  },
  isBusy,
})

// ── Derived state ──────────────────────────────────────────────────────────────
// Everything derived from store state alone (workspace readiness, match summaries,
// counts the dialogs gate on) — the ribbon, the console, workflows and dialogs read it.
const {
  detectedMaxKeypoints,
  detectedImageCount,
  posedImageCount,
  footprintImageCount,
  incompleteSensorIds,
  sensorSplits,
  filmGuess,
  editableClouds,
  meshClouds,
  hasSparse,
  alignedUuids,
  usedKeysOf,
  matchSummaries,
  matchNodePositions,
  matchStats,
} = host.workspace

// What the ribbon and the console guard on (core/help/commands.js NEED_CHECKS),
// and the image tab's overlay state the ribbon's contextual tab shows.
const { commandState, activeImageViewState } = host.ribbon

// Workflows: the runner and the builder's handlers. Interactive blocks open their
// command's dialog through the same dispatch as the ribbon.
const {
  workflowState,
  workflowRunner,
  workflowRunning,
  workflowPause,
  workflowStatuses,
  workflowCurrentBlockId,
  addNewWorkflow,
  onWorkflowUpdate,
  closeWorkflowBuilder,
  onWorkflowRun,
  runFieldCheck,
  runRebuild,
} = host.workflow

// After a step outdated the products: a toast offering Rebuild Outdated.
useRebuildOffer({ busy: isBusy })

// ── Viewer refs ───────────────────────────────────────────────────────────────
// Set by WorkspaceView; the command dispatch drives the viewers through them.
const viewerRef = ref(null)
const mapViewerRef = ref(null)

// ── View state ────────────────────────────────────────────────────────────────
// The 3D and map display toggles, the modes the ribbon enters, and what the
// ribbon's View tab shows as on.
const {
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
  turntable3d,
  replay3d,
  ortho3d,
  savedViews3d,
  mapGcpEdit,
  rasterGcpEdit,
  setPointSize,
  setCameraScale,
  setMapBasemap,
  ribbonViewState,
} = useViewState({ mapMode, mapFrame })

// Tools ▸ Model ▾ (region, orientation) and Point Cloud ▾ ▸ Align by point pairs:
// the 3D view's editing toolboxes and the picks they wait for.
const {
  regionEdit,
  regionDraft,
  fitRegionDraft,
  openRegionTool,
  applyRegion,
  removeRegion,
  orientEdit,
  orientDraft,
  orientPicking,
  orientPlanePicks,
  openOrientTool,
  applyOrientation,
  removeOrientation,
  toggleOrientPick,
  orientAutoUp,
  orientCentreOrigin,
  setOrientHeading,
  alignPairs,
  alignReferences,
  openAlignPairs,
  applyAlignPairs,
  viewerPickMode,
  onViewerPick,
  viewerMarkers,
  viewerRegionBox,
  viewerRegionStale,
  exitModelTool,
} = useModelTools({ activateTab, editableClouds, meshClouds, runEditClouds })

// ── Console ───────────────────────────────────────────────────────────────────
// True while a project is being restored — drives the interaction-blocking overlay.
// Project lifecycle: open / create / switch / delete, folder-backed storage,
// `.websfm` save+load, and the blocking load overlay they all share. Tabs and the
// 3D scene live here, so those two resets are injected.
const {
  openOnStart,
  projectLoading,
  projectLoadingProgress,
  projectLoadingLabel,
  handleCreateProject,
  handleCancelNewProject,
  openExample,
  folderPrompt,
  folderPromptProject,
  onFolderConnect,
  onFolderRepick,
  cancelFolderPrompt,
  openProjectFolder,
  moveCurrentProjectToFolder,
  offerFolderBeforeImport,
  moveCurrentProjectToBrowser,
  duplicateProjectById,
  saveProjectFile,
  onSaveProject,
  importProjectFile,
  onProjectFilePick,
  handleSwitchProject,
  handleDeleteProject,
  handleSetCrs,
  changeCrs,
  applyCrsSuggestion,
  reopenCurrentProject,
} = useProjectLifecycle({
  resetToViewer,
  // The scene, and every mode or draft of the project being left: a Region or
  // Orientation draft applied after the switch would write that project's box or frame
  // into the next one, and a selected GCP or the GCP report would name its points.
  clearViewerScene: () => {
    viewerRef.value?.exitTools?.()
    viewerRef.value?.clearReconstructionData()
    regionEdit.value = false
    orientEdit.value = false
    orientPicking.value = null
    alignPairs.value = null
    mapGcpEdit.value = false
    rasterGcpEdit.value = false
    scaleSetupMarkerId.value = null
    selectedGcpId.value = null
    gcpReport.value = []
  },
  isBusy,
  onProjectOpened: (id) => {
    restoreTabs(id)
    offerStoppedRuns(id)
  },
  onExampleOpened: () => ribbonRef.value?.showTab('reconstruct'),
})
// The tabs each project had open come back with it: after a reload, an update, or a
// switch to another project and back (composables/useTabMemory.js). Each kept tab
// reopens through its own opener, and only while what it shows still exists.
const sameId = (id) => (x) => String(x.id) === id
const { restoreTabs } = useTabMemory({
  tabs,
  activeTabId,
  activateTab,
  currentProjectId: computed(() => projectsStore.currentProjectId),
  projectIds: computed(() => projects.value.map((p) => p.id)),
  projectLoading,
  reopen: ({ type, id }) => {
    if (type === 'image') {
      const img = imagesStore.images.find(sameId(id))
      if (img) openImageTab(img.id, img.name)
    } else if (type === 'gcp') {
      const gcp = gcpsStore.gcps.find(sameId(id))
      if (gcp) openGcpTab(gcp.id, gcp.name)
    } else if (type === 'product') {
      const product = reconstructionStore.rasterProducts.find(sameId(id))
      if (product) openProductTab(product)
    } else if (type === 'raster') openRasterTab(id)
  },
})
const ribbonRef = ref(null)

// Open until the user closes it: a new user sees what a run is doing (and the log a bug
// report needs) without first finding the toggle.
const consoleOpen = ref(prefGet('consoleOpen') !== 'false')
watch(consoleOpen, (v) => prefSet('consoleOpen', v))
const devConsoleRef = ref(null)
// Cmd/Ctrl-K: open the console (if closed) and put the cursor in its prompt.
function focusConsole() {
  consoleOpen.value = true
  nextTick(() => devConsoleRef.value?.focusPrompt())
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────
// Settled once the project list is read and what the start shows is open. A script's new
// project waits for it (scriptProject.js): made earlier, the start would find no project
// and open the New Project dialog over it.
let startDone
const started = new Promise((resolve) => (startDone = resolve))
onMounted(async () => {
  window.addEventListener('keydown', (e) => {
    // A viewer (3D selection, measuring) or menu that acted on this key consumed it;
    // one key press does one thing, innermost first (see utils/keyRouting.js).
    // Keys are named in core/help/shortcuts.js, which the Shortcuts dialog lists.
    if (e.defaultPrevented) return
    if (matches(e, 'app.save')) {
      // Any focus, any dialog: the browser's own Save page is never what is meant.
      e.preventDefault()
      confirmSaved()
    } else if (matches(e, 'app.console') && !isModalOpen()) {
      // Not behind a dialog: the console under its inert backdrop could not be used.
      e.preventDefault()
      consoleOpen.value = !consoleOpen.value
    } else if (matches(e, 'app.consolePrompt') && !isModalOpen()) {
      e.preventDefault()
      focusConsole()
    } else if (matches(e, 'app.shortcuts') && viewerMayHandleKey(e)) {
      e.preventDefault()
      shortcutsOpen.value = true
    } else if (
      (matches(e, 'view3d.undo') || matches(e, 'view3d.redo')) &&
      activeTab.value?.id === 'viewer' &&
      viewerMayHandleKey(e)
    ) {
      // Point edits in the 3D view (reconstruction/cloudEdits.js); a photo's tab has its
      // own undo, the mask editor's.
      e.preventDefault()
      if (waitsForRun()) return
      if (matches(e, 'view3d.redo')) reconstructionStore.redoCloudEdit()
      else reconstructionStore.undoCloudEdit()
    } else if (
      (matches(e, 'picture.next') || matches(e, 'picture.prev')) &&
      activeTab.value?.type === 'image' &&
      viewerMayHandleKey(e)
    ) {
      e.preventDefault()
      stepImageTab(matches(e, 'picture.next') ? 1 : -1)
    } else if (matches(e, 'app.escape')) {
      if (!closeTopModal()) {
        // Nothing modal to dismiss — Escape exits mask/GCP-edit mode on the active tab.
        const tab = activeTab.value
        if (tab?.type === 'image' && imageViewPrefs.value.maskEdit) patchImageView({ maskEdit: false })
        else if (tab?.type === 'image' && imageViewPrefs.value.gcpEdit) exitGcpEdit()
        else if (tab?.type === 'digitize') digitize3d.back()
        // A 3D tool only from the 3D view: on another tab it is out of sight.
        else if (tab?.id === 'viewer' && exitModelTool()) {
          /* left the active 3D tool */
        } else if (mapGcpEdit.value && tab?.id === 'map') mapGcpEdit.value = false
        else if (rasterGcpEdit.value && tab?.type === 'raster') rasterGcpEdit.value = false
        // Marking a scale bar's point shows its toolbox over every view.
        else if (scaleSetupMarkerId.value != null) exitGcpEdit()
      }
    }
  })

  // What's New's badge, once the page has settled (the changelog is its own chunk).
  setTimeout(loadChangelog, 3000)

  try {
    const available = await opfs.isAvailable()
    if (!available) {
      setPersistenceAvailable(false)
      return
    }

    await loadIndex()
    startProjectSync()
    // The first project's dialog, the last project (Settings ▸ General ▸ On start), or
    // the project list.
    await openOnStart({ openLast: openLastProject.value })
  } finally {
    startDone()
  }
})

// ── Import (dropped / picked files) ──────────────────────────────────────────────
// The whole import funnel lives in useImportRouting; it drives the import modals
// (state in useModalsStore) and commits through these store actions.
const {
  importSession: sfmImportSession,
  openImport: openSfmImport,
  closeImport: closeSfmImport,
  commitImport: commitSfmImport,
} = useSfmInterop({
  addImages,
  importColmapModel,
  importInteropModel,
  activateTab,
})

const {
  cameraPickMode,
  openDroppedImport,
  onImportKindChosen,
  onImportSwitchKind,
  onCloudImport,
  onCloudPick,
  openRasterImport,
  onRasterPick,
  addImagesRouted,
  onCameraImport,
  onMetashapeImport,
  onMetashapePick,
  openMetashapeProject,
  onGcpImport,
  onFootprintImport,
  onFiducialImport,
  onGcpPick,
  onCameraPick,
  onColmapPick,
  onFiducialObsPick,
  onFiducialMarksPick,
  onVideoPick,
  onVideoImport,
} = useImportRouting({
  addGcps,
  addFootprints,
  addLines,
  importSensors,
  addPoses,
  addFiducialObs: addFiducialObservations,
  addFiducialMarks: importFiducialMarks,
  importColmap: importColmapModel,
  importCloud,
  importStreamedCloud: reconstructionStore.importStreamedCloud,
  importCopcCloud: reconstructionStore.importCopcCloud,
  progress: exportProgress,
  openSfmProject: openSfmImport,
  // A dropped `.tif` arrives as `image/tiff` and would otherwise be ingested as
  // a source photo, so the image path is routed through the georeference fork.
  importRaster,
  addImages,
  beforeAddImages: offerFolderBeforeImport,
  importProjectFile,
  activateTab,
  showGcps: () => {
    gcpTableOpen.value = true
  },
  showSensors: () => {
    sensorTableOpen.value = true
  },
  showPoses: () => {
    poseTableOpen.value = true
  },
})

// Footprints from imported camera poses: build one "footprints" set, then open
// the map and zoom to it so the result is immediately visible (and any "they
// landed somewhere unexpected" problem is obvious).
// On the terrain the run reads a DEM or downloads terrain tiles first, which can take a
// while: it shows in the progress window, whose Cancel stops the download.
async function onFootprintFromPoses(settings) {
  footprintFromPosesOpen.value = false
  if (settings.ground !== 'dem') {
    const { computed: n, setId } = await computeFootprints(settings)
    if (n > 0 && setId) zoomToVectorSet(setId)
    return
  }
  const controller = new AbortController()
  exportProgress.open(msg('progress.title.footprints'), 1, () => controller.abort(), { indeterminate: true })
  let result = null
  try {
    result = await computeFootprints(settings, { signal: controller.signal })
  } finally {
    await exportProgress.close(!!result && !result.cancelled && result.computed > 0)
  }
  if (result.computed > 0 && result.setId) zoomToVectorSet(result.setId)
}

// ── Export (camera params + products) ───────────────────────────────────────────
const {
  exportKind,
  onExportRun,
  runExport,
  exportTargetCloud,
  exportTargetProduct,
  exportTargetVectorSet,
  exportChoices,
  setExportTarget,
  openCloudExport,
  openProductExport,
  downloadRasterOriginal,
  downloadImageOriginal,
  openVectorExport,
  openLines3dExport,
  openFootprintExport,
  exportContours,
  exportTerrain,
  exportClipped,
  exportMeasurementScope,
  exportNameBase,
  openMeasurementExport,
  measurementExportCrs,
} = useExports({
  poses,
  sensors,
  images,
  matchStore,
  clouds,
  selectedCloud,
  mainSparseCloud,
  dem,
  ortho,
  georef,
  currentProjectName,
  currentCrs,
  summary: reconSummary,
  progress: exportProgress,
  effectiveFrameSpec,
})

// What each run-style dialog does on Run (close it, run the pipeline stage).
const {
  onDetectRun,
  onMatchRun,
  georeferenceAfterReconstruct,
  closeReconstructModal,
  onReconstructRun,
  onGeoreferenceRun,
  editMask,
  onDepthMapsRun,
  onDenseRun,
  onDemRun,
  onOrthoRun,
  onMeshRun,
  onCropCloudRun,
  onFilterCloudRun,
  onGradualSelectionRun,
  onMergeCloudsRun,
  onEditSelection,
  onOptimizeCamerasRun,
  onAutoMaskRun,
  onMaskFilesImport,
  previewAutoMask,
  cancelMaskPreview,
  onImageQualityEstimate,
  onImageQualityGroup,
  onImageQualityRemove,
  onToolEditRun,
  onSectionRun,
  onProductToolRun,
  onReflectanceRun,
  onCoregisterRun,
  onImportProject,
  onDetectTargetsRun,
} = useDialogRuns({
  pipeline: {
    runDetect,
    runMatch,
    runReconstruct,
    runComputeDepthMaps,
    runDensify,
    runGenerateDem,
    runGenerateOrtho,
    runGenerateMesh,
    runEditClouds,
    runTextureMesh,
    exportProgress,
    lastRun,
  },
  openImageTab,
  refreshGcpReport,
  requestRemoveImages: (ids) => requestRemoveImages(ids),
  moveCurrentProjectToFolder: () => moveCurrentProjectToFolder(),
})

// ── Confirm-before-destroy ────────────────────────────────────────────────────
// Every irreversible action (remove image / sensor / cloud / raster / GCP /
// shapefile, clear keypoints) routes through one of the two dialogs owned here.
// Tabs live in App.vue, so the close-the-subject's-tab callbacks are injected.
const {
  pendingImageDelete,
  requestRemoveImages,
  confirmRemoveImages,
  deleteMessage,
  pendingConfirm,
  runPendingConfirm,
  cancelPendingConfirm,
  confirmRemoveSensor,
  confirmRemoveCloud,
  confirmRemoveRaster,
  confirmRemoveGcp,
  confirmRemoveGcpObservation,
  confirmRemoveVectorSet,
  confirmRemoveFootprints,
  confirmRemoveLine3d,
  confirmRemoveVertex3d,
  confirmClearKeypoints,
  confirmRemoveMatches,
} = useConfirmations({ closeTabForImage, closeTabForRaster, removeGcpAndCloseTab, removeGcpObservation })

// DEM / ortho / reference-raster tabs: opening, renaming and removing them, the
// raster in front for the ribbon's contextual tab, and moving a TIFF between the
// source images and the reference data.
const {
  productViewerRefs,
  activeRasterTab,
  activeProductViewer,
  openComputedProductTab,
  renameProductFromSidebar,
  confirmRemoveProduct,
  openRasterTab,
  renameRasterFromSidebar,
  onRasterImportAsImage,
  confirmRasterToImage,
  convertImageToRaster,
  rasterBeingStyled,
  onRasterStyleApply,
} = useRasterTabs({
  tabs: { activeTab, openProductTab, openRasterTabRaw, closeTab, closeTabForRaster, closeTabForImage, setTabTitle },
  openRasterImport,
})

// Autosaved idle sessions can close quietly. Prompt only while closing would
// interrupt compute, project I/O, or an import whose source bytes are not yet safe.
// The same condition holds back reloading into a new app version (UpdatePrompt).
const workInFlight = computed(
  () =>
    progressOpen.value ||
    // A dialog's own run (Read text, Split panoramic strips) shows no progress card.
    !!dialogRunTitle.value ||
    // Between a workflow's stages no progress card is up, but the run is not done.
    workflowRunning.value ||
    projectLoading.value ||
    pendingImageWork.value > 0 ||
    pendingRasterWork.value > 0 ||
    pendingPersistence.value > 0 ||
    persistenceFailures.value.length > 0,
)
useBeforeUnload(() => workInFlight.value)
// Which of those holds the tab, as an id UpdatePrompt words ("… once the project is saved").
const workInFlightReason = computed(() => {
  if (progressOpen.value || dialogRunTitle.value) return 'run'
  if (workflowRunning.value) return 'workflow'
  if (projectLoading.value) return 'opening'
  if (pendingImageWork.value > 0) return 'images'
  if (pendingRasterWork.value > 0) return 'rasters'
  if (pendingPersistence.value > 0) return 'saving'
  if (persistenceFailures.value.length > 0) return 'saveFailed'
  return ''
})

// A run left alone: wake lock, progress in the tab title, a notification when it ends
// in a hidden tab, and a toast when a stage logged errors.
useRunAttention({
  progressOpen,
  progressTitle,
  progressPercent,
  progressIndeterminate,
  lastRun,
  workflowRunning,
  workflowPause,
  workflowOutcome: workflowRunner.lastOutcome,
  openConsole: () => {
    consoleOpen.value = true
  },
})

// The picture of the project in the project list (useProjectPreview.js).
useProjectPreview({ viewerRef, lastRun, pickerOpen: () => useModalsStore().projectPickerOpen })

// ── ImageViewer refs (for imperative mask ops) ────────────────────────────────
const imageViewerRefs = reactive({})

// The 2D map's Measure context for the Ribbon (null in the model frame without a raster):
// the same state shape the raster tab reports, read through the map's handles.
const mapMeasure = computed(() =>
  mapMeasureTargets.value.length
    ? {
        targets: mapMeasureTargets.value,
        targetId: mapMeasureTargetId.value,
        kind: mapMeasureTarget.value?.kind ?? null,
        measure: mapViewerRef.value?.measureState ?? null,
      }
    : null,
)

// ── Commands ──────────────────────────────────────────────────────────────────
// Every ribbon button, console verb, viewer menu and interactive workflow block.
const { handleCommand, pickSfmFiles, pickSfmFolder, pickInteropSource, pickProjectFile } = useCommandDispatch({
  tabs: { activateTab, activeView, activeTab, activeImageTab, openProductTab, stepImageTab },
  viewers: { viewerRef, mapViewerRef, imageViewerRefs, activeProductViewer, activeRasterTab },
  view: {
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
    mapGcpEdit,
    rasterGcpEdit,
    setPointSize,
    setCameraScale,
    setMapBasemap,
  },
  map: { toggleModelFrame },
  tools: {
    openRegionTool,
    openOrientTool,
    openAlignPairs,
    openFiducialDetect,
    openFiducialCalibrate,
    refreshGcpReport,
    openQuality,
    digitize3d,
  },
  exports: {
    exportKind,
    downloadRasterOriginal,
    openFootprintExport,
    openMeasurementExport,
    openLines3dExport,
    openProductExport,
  },
  removals: { confirmRemoveRaster, confirmRemoveProduct, requestRemoveImages, confirmRemoveFootprints },
  imports: {
    cameraPickMode,
    addImagesRouted,
    onGcpPick,
    onCameraPick,
    onFiducialObsPick,
    onFiducialMarksPick,
    onColmapPick,
    onMetashapePick,
    openMetashapeProject,
    onCloudPick,
    onRasterPick,
    onVideoPick,
    onProjectFilePick,
  },
  consoleOpen,
})

// The console's command line acts through the host's environment (usePipelineHost.js).
const consoleEnv = host.consoleEnv
// The assistant's proposals run through it too, as typed lines (useAssistant.js).
bindConsole({ env: consoleEnv, show: () => (consoleOpen.value = true) })
// window.websfm: the operation registry for a script or browser agent in this tab.
installScriptApi(
  window,
  createScriptProject({
    currentProjectId,
    currentCrs,
    images,
    sensors,
    gcps: storeToRefs(gcpsStore).gcps,
    clouds,
    dem,
    ortho,
    busy: () => isBusy.value,
    started,
    createProject: handleCreateProject,
    addImages,
    suggestCrs: () => crsSuggestion.value,
    setCrs: changeCrs,
    addGcps,
    importSensors,
    readGeoPackageFile: (arg) => import('./workers/computeClient.js').then((m) => m.readGeoPackageFile(arg)),
    saveProjectFile,
    runExport,
    tapLog,
  }),
)

// ── Dialog hosts ──────────────────────────────────────────────────────────────
// WorkspaceView and the dialog hosts (ProjectModals / PipelineModals / DataModals)
// read store state themselves; this is the composed state and handlers they need
// (appContext.js).
provideAppContext({
  // Digitize 3D's tool, and what its toolbox asks for.
  digitize3d,
  openLines3dExport,
  confirmRemoveLine3d,
  confirmRemoveVertex3d,
  activateTab,
  // The 3D view keeps a tool open through a run its toolbox started (WorkspaceView).
  progressFromTool,
  // The progress card leaves the log lit and opens it (ProjectModals).
  consoleOpen,
  activeImageGcpGuides,
  activeImageGcps,
  activeTab,
  activeTabId,
  addGcpAtCoord,
  addGcpAtObservation,
  addNewWorkflow,
  activeImageTab,
  alignPairs,
  alignReferences,
  alignedUuids,
  allGcpsBrief,
  applyAlignPairs,
  applyCrsSuggestion,
  applyOrientation,
  applyRegion,
  assignGcpObservation,
  cancelPendingConfirm,
  cancelRun,
  changeGcpRole,
  checkGcpZAgainstReferenceDem,
  convertGcpHeightsTo,
  clearCurrentProjectDerived,
  closeAllTabs,
  closeOtherTabs,
  closeReconstructModal,
  closeSfmImport,
  closeTab,
  closeTabsToLeft,
  closeTabsToRight,
  closeWorkflowBuilder,
  commitSfmImport,
  confirmRemoveGcp,
  confirmRemoveGcpObservation,
  confirmRemoveImages,
  confirmRemoveSensor,
  deleteMessage,
  detectedImageCount,
  detectedMaxKeypoints,
  reopenCurrentProject,
  duplicateProjectById,
  editMask,
  editableClouds,
  exitGcpEdit,
  scaleSetupMarkerId,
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
  fiducialCalibrateImages,
  fiducialCalibrateSensor,
  fiducialDetectImages,
  fiducialDetectSensor,
  fiducialDisplayForImage,
  fillGcpZFromReferenceDem,
  fitRegionDraft,
  folderPrompt,
  folderPromptProject,
  cancelFolderPrompt,
  footprintImageCount,
  gcpReport,
  georeferenceAfterReconstruct,
  handleCancelNewProject,
  handleCommand,
  handleCreateProject,
  handleDeleteProject,
  handleSetCrs,
  handleSwitchProject,
  hasSparse,
  imageViewerRefs,
  incompleteSensorIds,
  sensorSplits,
  filmGuess,
  jumpToImage,
  mapFrame,
  mapGcpEdit,
  rasterGcpEdit,
  mapLayers,
  mapMeasureTarget,
  mapMeasureTargets,
  setMapMeasureTarget,
  mapNotes,
  mapViewerRef,
  markDisplayedFiducial,
  matchNodePositions,
  matchStats,
  matchSummaries,
  measurementExportCrs,
  meshClouds,
  modelCameras,
  modelMarkers,
  moveCurrentProjectToBrowser,
  moveCurrentProjectToFolder,
  moveTab,
  onCameraImport,
  onMetashapeImport,
  onDetectTargetsRun,
  onCloudImport,
  onCropCloudRun,
  onDemRun,
  onDenseRun,
  onDepthMapsRun,
  onDetectRun,
  onEditSelection,
  onExportRun,
  onFilterCloudRun,
  onFiducialImport,
  onFolderConnect,
  onFolderRepick,
  onFootprintFromPoses,
  onFootprintImport,
  onGcpImport,
  onGeoreferenceRun,
  onGradualSelectionRun,
  onAutoMaskRun,
  onMaskFilesImport,
  previewAutoMask,
  cancelMaskPreview,
  onImageQualityEstimate,
  onImageQualityGroup,
  onImageQualityRemove,
  onImportKindChosen,
  onImportSwitchKind,
  onMatchRun,
  onMergeCloudsRun,
  onMeshRun,
  onOptimizeCamerasRun,
  onOrthoRun,
  onProductToolRun,
  onReflectanceRun,
  onCoregisterRun,
  onRasterImportAsImage,
  onRasterStyleApply,
  onReconstructRun,
  onSaveProject,
  onSectionRun,
  onToolEditRun,
  onVideoImport,
  onImportProject,
  onViewerPick,
  onWorkflowRun,
  onWorkflowUpdate,
  runFieldCheck,
  runRebuild,
  openExample,
  openGcpView,
  openImageTab,
  openImageWithResiduals,
  openProjectFolder,
  orientAutoUp,
  orientCentreOrigin,
  orientDraft,
  orientEdit,
  orientPicking,
  orientPlanePicks,
  pendingConfirm,
  pendingImageDelete,
  pickGcpFromReference,
  pickProjectFile,
  pickSfmFiles,
  pickSfmFolder,
  pickInteropSource,
  posedImageCount,
  probeMapLayersAt,
  productViewerRefs,
  progressCancelling,
  progressComplete,
  progressCurrent,
  progressFraction,
  progressIndeterminate,
  progressLabel,
  progressOpen,
  progressPhase,
  progressSteps,
  progressSeen,
  progressTitle,
  progressTotal,
  progressUnit,
  projectLoading,
  projectLoadingLabel,
  projectLoadingProgress,
  rasterBeingStyled,
  refreshGcpReport,
  regionDraft,
  regionEdit,
  removeOrientation,
  removeRegion,
  runPendingConfirm,
  selectGcp,
  selectTool3d,
  measureTool3d,
  selectedGcpId,
  sensorForImage,
  setGcpGroundPosition,
  setOrientHeading,
  sfmImportSession,
  showCameras,
  showFootprints,
  showGrid,
  showLegend,
  showMapCameras,
  showMapGcps,
  mapLayersPanel,
  showMapGrid,
  startMarkingPoint,
  tabs,
  toggleOrientPick,
  turntable3d,
  replay3d,
  ortho3d,
  savedViews3d,
  usedKeysOf,
  viewerMarkers,
  viewerPickMode,
  viewerRef,
  viewerRegionBox,
  viewerRegionStale,
  workflowCurrentBlockId,
  workflowPause,
  workflowRunner,
  workflowRunning,
  workflowState,
  workflowStatuses,
  // ProjectModals: Settings holds back an import or reset, which reload the page.
  workInFlight,
})

// ── Sidebar ───────────────────────────────────────────────────────────────────
// The sections read store data themselves; this is everything else they need —
// App-level state and what each row action does (sidebar/sidebarContext.js).
const { context: sidebarContext, zoomToVectorSet } = useSidebarActions({
  tabs: { tabs, activateTab, openImageTab, setTabTitle },
  viewers: { viewerRef, mapViewerRef },
  state: {
    gcpReport,
    selectedGcpId,
    matchStats,
    incompleteSensorIds,
    sensorSplits,
    filmGuess,
    alignedUuids,
    hasSparse,
    openTabIds,
  },
  actions: {
    addImagesRouted,
    openDroppedImport,
    confirmClearKeypoints,
    requestRemoveImages,
    downloadImageOriginal,
    convertImageToRaster,
    confirmRemoveSensor,
    confirmRemoveMatches,
    confirmRemoveGcp,
    selectGcp,
    jumpToImage,
    openGcpView,
    confirmRemoveVectorSet,
    openVectorExport,
    confirmRemoveCloud,
    openCloudExport,
    openProductExport,
    openComputedProductTab,
    confirmRemoveProduct,
    renameProductFromSidebar,
    exportKind,
    openRasterTab,
    confirmRemoveRaster,
    downloadRasterOriginal,
    renameRasterFromSidebar,
    confirmRasterToImage,
  },
})
provideSidebar(sidebarContext)
</script>

<template>
  <div class="app">
    <UnsavedChangesCard
      :move-to-folder="() => moveCurrentProjectToFolder()"
      :open-project-settings="afterRun(() => (projectSettingsOpen = true))"
    />
    <MobileWarning />
    <BrowserWarning />
    <ToastStack />
    <ImportSummaryCard />
    <UpdatePrompt :busy="workInFlight" :busy-reason="workInFlightReason" />
    <Ribbon
      ref="ribbonRef"
      :active-view="activeView"
      :state="commandState"
      :view-state="ribbonViewState"
      :active-image-id="activeImageTab?.id ?? null"
      :active-image-name="activeImageTab?.name ?? null"
      :image-view-state="activeImageViewState"
      :active-raster="activeRasterTab"
      :map-measure="mapMeasure"
      :console-open="consoleOpen"
      :persistence-enabled="persistenceAvailable"
      :current-project-name="currentProjectName"
      :scene-type="currentSceneType"
      :run-locked="progressOpen"
      @command="handleCommand"
    />

    <ProjectModals />
    <PipelineModals />
    <DataModals />

    <GlossaryModal v-if="glossaryStore.isOpen" />
    <GuideModal v-if="guideStore.isOpen" />
    <!-- Hover help popups (glossary terms, field `?`s, nested cross-links). -->
    <HelpPopupStack />

    <div class="layout">
      <Sidebar :style="{ width: sidebarWidth + 'px' }" />
      <div class="sidebar-resizer" :title="t('common.dragResize')" @mousedown.prevent="startSidebarResize" />
      <WorkspaceView />
      <template v-if="assistantOpen">
        <div
          class="sidebar-resizer assistant-resizer"
          :title="t('common.dragResize')"
          @mousedown.prevent="startAssistantResize"
        />
        <AssistantPanel :style="{ width: assistantWidth + 'px', flexBasis: assistantWidth + 'px' }" />
      </template>
    </div>

    <!-- On-demand ONNX model download (consent + progress). Self-mounts from its
         store's `request` state whenever a learned backend needs uncached weights. -->
    <ModelDownloadModal />

    <!-- Floating "report a bug" button → Report a problem (it opens no issue by itself). -->
    <button
      v-if="showBugButton"
      class="bug-report-fab"
      :style="{ right: bugButtonRight }"
      :title="t('report.title')"
      :aria-label="t('report.title')"
      @click="reportProblemOpen = true"
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2l1.88 1.88M16 2l-1.88 1.88" />
        <path d="M9 7.13V6a3 3 0 1 1 6 0v1.13" />
        <path d="M12 20c-3.31 0-6-2.69-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.31-2.69 6-6 6z" />
        <line x1="12" y1="10" x2="12" y2="18" />
        <path d="M6 13H3M21 13h-3M6 9l-2.5-1M20.5 8L18 9M6 17l-2.5 1M20.5 18L18 17" />
      </svg>
    </button>

    <DevConsole v-if="consoleOpen" ref="devConsoleRef" :env="consoleEnv" :run-locked="progressOpen" />
  </div>
</template>

<style scoped>
/* Floating "report a bug" button, bottom-right. Sits above normal content but
   below modals/overlays (z 299+) so it never covers a dialog. Its `right` is
   bugButtonRight, above. */
.bug-report-fab {
  position: fixed;
  bottom: 18px;
  z-index: 200;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--panel, #2a2a2a);
  color: var(--text, #e6e6e6);
  border: 1px solid var(--panel-border, rgba(255, 255, 255, 0.15));
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.35);
  padding: 0;
  cursor: pointer;
  transition:
    transform 0.12s ease,
    background 0.12s ease,
    color 0.12s ease;
}
.bug-report-fab:hover {
  transform: translateY(-2px);
  background: var(--accent, #3b82f6);
  color: #fff;
}

.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
}

.layout {
  display: flex;
  flex: 1;
  min-height: 0;
  width: 100%;
}

/* Sidebar resize handle. Takes NO layout width (1px basis cancelled by a -1px
   margin), so the sidebar's own border-right stays the visual seam instead of a
   gap of page background sitting between the panels. The grab target is widened
   to ~7px by the ::after overlay, which is invisible but hoverable — so dragging
   is as easy as before while the handle only shows itself (accent line) on hover. */
.sidebar-resizer {
  flex: 0 0 1px;
  margin-right: -1px;
  position: relative;
  cursor: ew-resize;
  background: transparent;
  transition: background 0.12s;
  z-index: 5;
}
.sidebar-resizer::after {
  content: '';
  position: absolute;
  inset: 0 -3px;
}
.sidebar-resizer:hover {
  background: var(--accent);
}
/* The assistant's handle, on the panel's left edge: its border-left is the seam. */
.assistant-resizer {
  margin-right: 0;
  margin-left: -1px;
}
</style>
