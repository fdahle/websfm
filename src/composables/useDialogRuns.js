// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../core/i18n/msg.js'
import { render } from '../core/i18n/index.js'
import { t, tx, txError } from './useI18n.js'
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useCloudToolRequests } from './useCloudToolRequests.js'
import { cancelRun, isAbort } from '../workers/computeClient.js'
import { useImageViewSettings } from './useImageViewSettings.js'
import { useLog } from './useLog.js'
import { confirmDialog } from './useConfirmations.js'
import { useDemCoregistration } from './useDemCoregistration.js'
import { showToast } from './useToasts.js'
import { useProjectMerge } from './useProjectMerge.js'
import { useDetectTargets } from './useDetectTargets.js'
import { useAutoMaskRun } from './useAutoMaskRun.js'
import { startRunTime, watchRunTimes } from './useRunTimes.js'
import { useStorageForecast } from './useStorageForecast.js'
import { isImageEnabled } from '../core/imageEnabled.js'
import { qualityToMaxDim } from '../core/dense/depthMap.js'

// What each run-style dialog does on Run, lifted out of App.vue: close the dialog,
// then hand the settings to the pipeline (usePipeline) — and, for the few that
// need it, the follow-up (refit the georeference, close retired product tabs,
// download a section profile).
//
// Injected: `pipeline` (usePipeline's runners + its progress contract as
// `exportProgress`, and `lastRun`), `openImageTab` (useTabs), `refreshGcpReport` (useGcpEditing),
// `requestRemoveImages` (useConfirmations), `moveCurrentProjectToFolder` (useProjectLifecycle,
// offered before a run that will not fit in browser storage).
export function useDialogRuns({
  pipeline,
  openImageTab,
  refreshGcpReport,
  requestRemoveImages,
  moveCurrentProjectToFolder = async () => false,
}) {
  const {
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
  } = pipeline
  const { log } = useLog()
  const cloudToolRequests = useCloudToolRequests()
  const imagesStore = useImagesStore()
  const { images } = storeToRefs(imagesStore)
  const reconstructionStore = useReconstructionStore()
  const { reconStatus } = storeToRefs(reconstructionStore)
  const { georeference } = reconstructionStore
  const {
    detectFeaturesOpen,
    matchFeaturesOpen,
    reconstructOpen,
    georeferenceOpen,
    maskManagerOpen,
    depthMapsOpen,
    denseOpen,
    demOpen,
    orthoOpen,
    meshOpen,
    cropCloudOpen,
    filterCloudOpen,
    filterCloudPreset,
    mergeCloudsOpen,
    toolModal,
    coregisterInitial,
    importProjectOpen,
    autoMaskOpen,
  } = storeToRefs(useModalsStore())
  const demCoregistration = useDemCoregistration()
  const { patchImageView } = useImageViewSettings()
  // How long each step took, for the hint before its next Run (useRunTimes.js).
  if (pipeline.lastRun) watchRunTimes(pipeline.lastRun)

  // What each run that writes much will write, for the storage forecast (useStorageForecast.js).
  const { roomForRun } = useStorageForecast({ moveCurrentProjectToFolder })
  const enabledImages = () => images.value.filter(isImageEnabled)
  function depthInput(settings) {
    const cams = reconstructionStore.mainSparseCloud?.cameras
    const photos = enabledImages().filter((im) => cams?.has(im.uuid))
    const sizes = photos.map((im) => ({ width: im.meta?.width || 0, height: im.meta?.height || 0 }))
    const nativeLong = sizes.reduce((m, s) => Math.max(m, s.width, s.height), 0)
    return { sizes, maxDim: settings.maxDim > 0 ? settings.maxDim : qualityToMaxDim(settings.quality, nativeLong) }
  }
  async function rasterInput(kind, settings) {
    const size = await reconstructionStore.estimateRasterSize(kind, settings).catch(() => null)
    return size?.width > 0 ? { width: size.width, height: size.height } : {}
  }

  async function onDetectRun(settings) {
    detectFeaturesOpen.value = false
    const photos = settings.onlyIds?.length ?? enabledImages().length
    if (!(await roomForRun('detect', { images: photos, maxKeypoints: settings.maxKeypoints }))) return
    runDetect(settings)
  }
  function onMatchRun(settings) {
    matchFeaturesOpen.value = false
    runMatch(settings)
  }
  // A Georeference request may hand off to the normal reconstruction dialog so the
  // user retains control over its settings. Only after a successful sparse run do we
  // fit the final SfM→project-CRS similarity.
  const georeferenceAfterReconstruct = ref(false)
  // Georeference ▸ Hold to a reference DEM: { referenceId, stableSetId, sigma } for the
  // run the Reconstruct dialog starts (sparseRun.js demHoldInput), or null.
  const demHoldRequest = ref(null)
  function closeReconstructModal() {
    reconstructOpen.value = false
    georeferenceAfterReconstruct.value = false
    demHoldRequest.value = null
  }
  async function onReconstructRun(settings) {
    startRunTime('sparse')
    const finishGeoreference = georeferenceAfterReconstruct.value
    const demHold = demHoldRequest.value
    reconstructOpen.value = false
    georeferenceAfterReconstruct.value = false
    demHoldRequest.value = null
    await runReconstruct(demHold ? { ...settings, demHold } : settings)
    if (finishGeoreference && reconStatus.value === 'done') {
      await georeference()
      await refreshGcpReport()
    }
    // The products of the previous model stay (marked outdated), so their tabs stay too.
  }

  async function onGeoreferenceRun({ mode, demHold = null }) {
    georeferenceOpen.value = false
    if (mode === 'adjust' || mode === 'dem') {
      georeferenceAfterReconstruct.value = true
      demHoldRequest.value = mode === 'dem' ? demHold : null
      reconstructOpen.value = true
      return
    }
    await georeference()
    await refreshGcpReport()
  }

  // Open an image from the Mask Manager and drop straight into mask-edit mode.
  // View ▸ Masks ▸ Open: the photo in its tab, its mask shown.
  function editMask(id) {
    maskManagerOpen.value = false
    openImageTab(id)
    patchImageView({ showDepth: false, showMask: true })
  }
  async function onDepthMapsRun(settings) {
    depthMapsOpen.value = false
    if (!(await roomForRun('depth', depthInput(settings)))) return
    startRunTime('depth')
    runComputeDepthMaps(settings)
  }
  async function onDenseRun(settings) {
    denseOpen.value = false
    // A point seen in two maps at least: the forecast leans high.
    if (!(await roomForRun('dense', { maps: reconstructionStore.depthMapsMeta, views: 2 }))) return
    startRunTime('dense')
    runDensify(settings)
  }
  // Products: generation just produces the product; the user opens it via the
  // Products sidebar section (double-click / "Open in tab") when they want to inspect it.
  async function onDemRun(settings) {
    demOpen.value = false
    if (!(await roomForRun('dem', await rasterInput('dem', settings)))) return
    startRunTime('dem')
    await runGenerateDem(settings)
  }
  async function onOrthoRun(settings) {
    orthoOpen.value = false
    if (!(await roomForRun('ortho', await rasterInput('ortho', settings)))) return
    startRunTime('ortho')
    await runGenerateOrtho(settings)
  }
  // The solver ran out of memory (core/products/meshQuality.js): build it again coarser?
  const offerLowerMesh = ({ suggestedQuality }) =>
    confirmDialog({
      title: t('ask.meshMemory.title'),
      message: suggestedQuality
        ? t('ask.meshMemory.quality', { quality: t(`mesh.preset.${suggestedQuality}.label`) })
        : t('ask.meshMemory.depth'),
      confirmLabel: t('ask.meshMemory.confirm'),
      danger: false,
    })
  async function onMeshRun(settings) {
    startRunTime('mesh')
    meshOpen.value = false
    const projectId = useProjectsStore().currentProjectId
    let run = settings
    for (;;) {
      const lower = (await runGenerateMesh(run))?.lower
      if (!lower || !(await offerLowerMesh(lower))) return
      if (useProjectsStore().currentProjectId !== projectId) return
      run = { ...run, ...lower.suggestedSettings }
    }
  }
  // Cloud editing. Each modal emits a ready-made request ({ sourceIds, settings, name });
  // the mode is fixed by which modal sent it. Always adds a new cloud — non-destructive.
  async function onCropCloudRun(req) {
    cropCloudOpen.value = false
    await runEditClouds({ ...req, mode: 'crop' })
  }
  async function onFilterCloudRun(req) {
    filterCloudOpen.value = false
    filterCloudPreset.value = null
    await runEditClouds({ ...req, mode: 'filter' })
  }
  // Sparse gradual selection (Tools ▸ Model ▾): the products built on the model stay,
  // marked outdated.
  async function onGradualSelectionRun(req) {
    toolModal.value = null
    await runEditClouds({ ...req, mode: 'sparse' })
  }
  async function onMergeCloudsRun(req) {
    mergeCloudsOpen.value = false
    await runEditClouds({ ...req, mode: 'merge' })
  }
  // 3D-viewer rectangle/lasso selection: one masked edit per selected cloud. The
  // store refines a derived cloud in place and forks a derived copy of anything else.
  async function onEditSelection({ edits, keepSelected, classValue = null }) {
    for (const { cloudId, mask, selection } of edits) {
      // Cancel terminates the worker for this cloud; it must also stop the rest.
      // With a class, the selection is reclassified instead of kept or deleted. A
      // streamed cloud's selection is its recorded shapes (core/lod/transform.js).
      const pick = selection ? { selection } : { mask }
      const result =
        classValue != null
          ? await runEditClouds(
              { mode: 'classify', sourceIds: [cloudId], settings: { ...pick, classValue } },
              { fromTool: true },
            )
          : await runEditClouds(
              { mode: 'mask', sourceIds: [cloudId], settings: { ...pick, keepSelected } },
              { fromTool: true },
            )
      if (result?.cancelled) break
    }
  }

  async function onOptimizeCamerasRun(req) {
    toolModal.value = null
    await runEditClouds({ ...req, mode: 'optimize' })
  }

  // Image quality: scoring runs behind the shared progress bar; the dialog stays open
  // underneath and fills in as the scores land.
  // Masks… (Tools ▸ Images ▾): the rules (the edges, the text, colour, flat areas) or
  // mask files, in the progress window; the dialog's preview runs the rules on one photo.
  const { runAutoMask, previewAutoMask, cancelPreview: cancelMaskPreview } = useAutoMaskRun(exportProgress)
  async function onAutoMaskRun(req) {
    autoMaskOpen.value = false
    await runAutoMask(req)
  }
  // req: { files, pairing: 'name' | 'all', imageIds, existing }
  async function onMaskFilesImport(req) {
    autoMaskOpen.value = false
    const total = req.pairing === 'all' ? req.imageIds.length : req.files.length
    exportProgress.open(msg('progress.title.maskImport'), total, null, { unit: 'photos' })
    let ok = false
    try {
      await imagesStore.importMaskFiles(req.files, {
        existing: req.existing,
        imageIds: req.imageIds,
        pairing: req.pairing,
        onProgress: (d, n) => exportProgress.report(d, n, msg('progress.label.importingMasks')),
      })
      ok = true
    } catch (err) {
      log(`Importing the masks failed: ${err?.message ?? err}`, 'error', 'Images')
      showToast(msg('toast.maskImportFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    } finally {
      await exportProgress.close(ok)
    }
  }

  async function onImageQualityEstimate(ids) {
    const total = ids?.length ?? images.value.length
    exportProgress.open(msg('progress.title.imageQuality'), total, () => cancelRun('image quality cancelled'), {
      unit: 'images',
    })
    // The bar fills only for a run that finished (close(ok)); a failure says why.
    let ok = false
    try {
      await imagesStore.estimateImageQuality(ids, {
        onProgress: (d, t) => exportProgress.report(d, t, msg('progress.label.scoringImages')),
        isCancelled: () => exportProgress.aborted.value,
      })
      ok = true
    } catch (err) {
      log(`Scoring image quality failed: ${err?.message ?? err}`, 'error', 'Images')
      showToast(msg('toast.qualityFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    } finally {
      await exportProgress.close(ok)
    }
  }
  function onImageQualityGroup(ids) {
    imagesStore.createImageGroup({ name: t('toast.lowQualityGroup'), imageIds: ids })
  }
  function onImageQualityRemove(ids) {
    toolModal.value = null
    requestRemoveImages(ids)
  }

  // Tools-tab edits that run through the store's cloud-edit path: dialog id → edit
  // mode (core/products/* via workers/ops/cloud.js). Non-destructive, every one.
  const TOOL_EDIT_MODES = {
    'estimate-normals': 'normals',
    'classify-ground': 'classify-ground',
    'transform-cloud': 'transform',
    'align-icp': 'icp',
    'cloud-distance': 'distance',
    'clean-mesh': 'mesh-clean',
    'smooth-mesh': 'mesh-smooth',
    'decimate-mesh': 'mesh-decimate',
    'crop-mesh': 'mesh-crop',
    'mesh-to-points': 'mesh-sample',
  }
  async function onToolEditRun(req) {
    // Texture is a mesh tool, but it reads the photos: its own store run, not an edit.
    if (toolModal.value === 'texture-mesh') {
      toolModal.value = null
      await runTextureMesh(req)
      return
    }
    const mode = TOOL_EDIT_MODES[toolModal.value]
    toolModal.value = null
    if (mode === 'distance') req = { ...req, style: distanceStyle(req.settings.signed) }
    if (mode === 'classify-ground') req = await groundRequest(req)
    if (mode && req) await runEditClouds({ ...req, mode })
  }
  // Classify points' frame (useCloudToolRequests.js): refused for a model in model
  // units, with the reason in the log and a toast.
  async function groundRequest(req) {
    const r = await cloudToolRequests.groundRequest(req)
    if (r.reason) {
      log(`Ground filter: ${render(r.reason)}`, 'error', 'Products')
      showToast(r.title, { detail: r.reason, kind: 'error', ms: 6000 })
      return null
    }
    if (r.note) log(r.note, 'info', 'Products')
    return r.request
  }
  // A distance result opens coloured by distance: a signed one on the diverging ramp
  // with a symmetric range (white = no change), an unsigned one sequential from 0.
  // The range is the 95th-percentile magnitude so a few far points don't wash it out.
  function distanceStyle(signed) {
    return (stats) => {
      const m = stats?.p95Abs > 0 ? stats.p95Abs : Math.max(Math.abs(stats?.min ?? 0), Math.abs(stats?.max ?? 0)) || 1
      return signed
        ? { field: 'attribute:distance', ramp: 'rdbu', range: 'manual', min: -m, max: m }
        : { field: 'attribute:distance', ramp: 'viridis', range: 'manual', min: 0, max: m }
    }
  }
  // Section: the slice is added as a cloud, then its 2D profile downloaded.
  async function onSectionRun({ download, fileName, ...req }) {
    toolModal.value = null
    const result = await runEditClouds({ ...req, mode: 'section' })
    if (!result.ok || download === 'none') return
    cloudToolRequests.downloadSectionProfile(reconstructionStore.selectedCloud, req.settings, download, fileName)
  }
  // Contours, Terrain, Clip raster: behind the progress bar, so the run shows it is
  // busy, keeps others from starting and can be cancelled (their work is in the worker).
  // A product tool's run: its progress title, and the English its log lines start with.
  // The run's title: progress.title.<tool> (core/i18n); the log names it in English.
  const PRODUCT_TOOLS = new Set(['contours', 'terrain', 'clip'])
  async function onProductToolRun(fn, settings, tool = null) {
    const title = msg(`progress.title.${PRODUCT_TOOLS.has(tool) ? tool : 'exporting'}`)
    const label = render(title)
    toolModal.value = null
    let cancelled = false
    // One worker call with no count of its own: the bar is animated, not left at 0 %.
    exportProgress.open(
      title,
      1,
      () => {
        cancelled = true
        cancelRun(`${label.toLowerCase()} cancelled`)
      },
      { indeterminate: true },
    )
    let ok = false
    try {
      await fn(settings)
      ok = true
    } catch (err) {
      if (cancelled) log(`${label} cancelled`, 'info', 'Export')
      else {
        log(`${label} failed: ${err?.message ?? err}`, 'error', 'Export')
        showToast(t('progress.failed', { title: tx(title) }), {
          detail: txError(err),
          kind: 'error',
          ms: 6000,
        })
      }
    } finally {
      await exportProgress.close(ok)
    }
  }

  // Products ▸ Reflectance map: behind the progress bar; the map lands in Reference Data.
  async function onReflectanceRun(settings) {
    toolModal.value = null
    exportProgress.open(msg('progress.title.reflectance'), 1, () => cancelRun('reflectance map cancelled'), {
      unit: 'blocks',
    })
    let record = null
    try {
      record = await reconstructionStore.generateReflectanceMap(settings, (d, t, label) =>
        exportProgress.report(d, t, label),
      )
    } catch (err) {
      log(`Building the reflectance map failed: ${err?.message ?? err}`, 'error', 'Products')
      showToast(msg('toast.reflectanceFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    } finally {
      await exportProgress.close(!!record)
    }
    if (record)
      showToast(msg('toast.added', { name: record.name }), {
        detail: msg('toast.addedBands'),
        ms: 8000,
      })
  }

  // Co-register DEM: close the dialog, co-register, and say how far the DEM moved.
  async function onCoregisterRun(settings) {
    toolModal.value = null
    coregisterInitial.value = null
    // Busy while it runs (it samples the reference on this thread: no Cancel).
    exportProgress.open(msg('progress.title.coregister'), 1, () => {}, { indeterminate: true })
    let ok = false
    try {
      const { result, record, unit } = await demCoregistration.run(settings)
      const nmad = msg('toast.coregNmad', {
        stable: settings.stableSetId ? 'yes' : 'no',
        before: result.before.nmad,
        after: result.after.nmad,
        unit: unit ? ` ${unit}` : '',
      })
      showToast(record ? msg('toast.added', { name: record.name }) : msg('toast.coregGeoref'), {
        detail: record ? nmad : msg('toast.coregRebuild', { nmad }),
        ms: 8000,
      })
      ok = true
    } catch (err) {
      log(`Co-registration failed: ${err?.message ?? err}`, 'error', 'Products')
      showToast(msg('toast.coregFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    } finally {
      await exportProgress.close(ok)
    }
  }

  // Import ▸ Project into this project (useProjectMerge), behind the run progress bar.
  const { importProjectInto } = useProjectMerge()
  async function onImportProject(sourceId, options = {}) {
    importProjectOpen.value = false
    // Cancel stops between batches (no worker to terminate).
    exportProgress.open(msg('progress.title.importProject'), 0, () => {}, { unit: 'photos' })
    let ok = false
    try {
      const r = await importProjectInto(sourceId, exportProgress.report, () => exportProgress.aborted.value, options)
      ok = !!r && !r.cancelled
    } finally {
      await exportProgress.close(ok)
    }
  }

  // Tools ▸ Images ▸ Detect targets (useDetectTargets), behind the run progress bar.
  const detectTargets = useDetectTargets()
  async function onDetectTargetsRun({ settings, plan }) {
    toolModal.value = null
    // Cancel stops taking photos and ends the workers' current ones (computeClient cancelRun).
    exportProgress.open(
      msg('progress.title.targets'),
      plan.photos.length,
      () => cancelRun('target detection cancelled'),
      {
        unit: 'photos',
      },
    )
    let ok = false
    try {
      const r = await detectTargets.run(settings, plan, exportProgress.report, () => exportProgress.aborted.value)
      if (r.cancelled) return
      ok = r.found > 0
      showToast(r.found ? msg('toast.targetsPlaced', { n: r.found }) : msg('toast.noTarget'), {
        detail: r.found
          ? msg('toast.targetsCheck')
          : settings.kind === 'apriltag' || settings.kind === 'aruco'
            ? msg('toast.noTag', {
                tag: settings.kind === 'aruco' ? `ArUco ${settings.arucoDict.toUpperCase()}` : 'tag36h11',
              })
            : msg('toast.noTargetDetail'),
        kind: r.found ? 'success' : 'warn',
      })
    } catch (err) {
      if (!isAbort(err)) {
        const detail = String(err?.message ?? err)
        log(`Detect targets failed: ${detail}`, 'error', 'Georeferencing')
        showToast(msg('toast.targetsFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
      }
    } finally {
      await exportProgress.close(ok)
    }
  }

  return {
    onCoregisterRun,
    onImportProject,
    onDetectTargetsRun,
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
  }
}
