// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computed, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useWorkflowsStore } from '../stores/useWorkflowsStore.js'
import { createWorkflow, resolveWorkflowSettings, WORKFLOW_BLOCK_BY_ID } from '../core/workflow.js'
import { fieldCheckWorkflow } from '../core/fieldCheck.js'
import { rebuildWorkflow } from './useRebuildOutdated.js'
import { gateMetricValue, GATE_METRIC_BY_ID } from '../core/workflowGate.js'
import { cameraCenter } from '../core/sfm/geometry.js'
import { qualityVerdicts } from '../core/features/imageQuality.js'
import { selectedSparseIndices } from '../core/sfm/gradualSelection.js'
import { packSparseCloud } from '../core/sfm/resultCodec.js'
import { cancelRun as cancelWorkers, sparseMetrics } from '../workers/computeClient.js'
import { useComputeSettings } from './useComputeSettings.js'
import { useDatasetRecommendations } from './useDatasetRecommendations.js'
import { useLog } from './useLog.js'
import { useQualityReport } from './useQualityReport.js'
import { useWorkflowRunner } from './useWorkflowRunner.js'
import { useCloudToolRequests } from './useCloudToolRequests.js'
import { useAutoMaskRun } from './useAutoMaskRun.js'
import { msg } from '../core/i18n/msg.js'
import { render } from '../core/i18n/index.js'
import { t, tx } from './useI18n.js'
import { showToast } from './useToasts.js'

// Workflow execution wired to the app, lifted out of App.vue: the state the runner
// preflights against, how an automated block runs (and how it is judged to have
// replaced its output), and the builder dialog's handlers.
//
// Injected: `ready` (useWorkspaceState's readiness flags, and `posedImageCount` for
// the Match block's automatic pairing), `pipeline` (usePipeline's
// runners, cancelRun and its progress contract as `progress`), `openInteractive(id)` (the command dispatch — an interactive
// block opens its command's own dialog).
export function useWorkflowWiring({ ready, pipeline, openInteractive }) {
  const { log } = useLog()
  const cloudToolRequests = useCloudToolRequests()
  const { kpImageCount, sparseReady, cloudReady, denseReady, meshReady, demReady, orthoReady, posedImageCount } = ready
  // Lazy: the profile is only computed when a Match block resolves 'auto' pairing.
  const { profile: datasetProfile } = useDatasetRecommendations()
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
    cancelRun,
    progress,
  } = pipeline
  const imagesStore = useImagesStore()
  const { images } = storeToRefs(imagesStore)
  // Masks ▸ Rules as a block: the dialog's run, behind the same progress window.
  const { runAutoMask } = useAutoMaskRun(progress)
  const { matchRun, usableMatchCount } = storeToRefs(useMatchesStore())
  const { currentSceneType } = storeToRefs(useProjectsStore())
  const {
    clouds,
    mainSparseCloud,
    mainDenseCloud,
    mainMeshCloud,
    depthMaps,
    depthMapCount,
    dem,
    ortho,
    denseSummary,
    meshSources,
    canGeoreference,
  } = storeToRefs(useReconstructionStore())
  // The main dense cloud / mesh when the pipeline built it: what Dense Model and Build
  // Mesh produced last (a build makes its output the main one).
  const builtMain = (main) => (main.value && !main.value.imported && !main.value.derived ? main.value : null)
  const { computeHealth } = useQualityReport()
  const workflowsStore = useWorkflowsStore()
  const { addWorkflow, updateWorkflow, recordRun: recordWorkflowRun } = workflowsStore
  const { workflowBuilderOpen } = storeToRefs(useModalsStore())
  const {
    useGpu: workflowUseGpu,
    memBudgetBytes: workflowMemBudgetBytes,
    memBudgetRamBytes: workflowRamBudgetBytes,
  } = useComputeSettings()

  // Workflow preflight/execution state uses semantic output names rather than UI
  // counter names. The runner re-reads this computed before every block, so outputs
  // produced by the previous stage become immediately reusable.
  const workflowState = computed(() => ({
    sceneType: currentSceneType.value,
    images: images.value.length > 0,
    keypoints: kpImageCount.value >= 2,
    matches: usableMatchCount.value > 0,
    sparse: sparseReady.value,
    depthMaps: depthMapCount.value > 0,
    cloud: cloudReady.value,
    dense: denseReady.value,
    dem: demReady.value,
    mesh: meshReady.value,
    surface: demReady.value || meshReady.value,
    ortho: orthoReady.value,
    texturedMesh: clouds.value.some((c) => c.kind === 'mesh' && !!c.texture),
  }))

  // The runner's source check: images whose file can no longer be read (and had
  // no copy in project storage to heal from), named in one warning.
  async function checkImageSources() {
    const lost = await imagesStore.probeImageSources()
    if (!lost.length) return null
    return msg('workflowBuilder.run.lostSources', {
      n: lost.length,
      names: lost
        .slice(0, 3)
        .map((img) => img.name)
        .join(', '),
      more: lost.length > 3 ? 'yes' : 'no',
    })
  }

  async function runAutomatedWorkflowBlock(type, rawSettings, context = {}) {
    const autoPairing = type === 'match-features' && (rawSettings.strategy ?? 'auto') === 'auto'
    const settings = resolveWorkflowSettings(type, rawSettings, {
      useGpu: workflowUseGpu.value,
      memBudgetBytes: workflowMemBudgetBytes.value,
      ramBudgetBytes: workflowRamBudgetBytes.value,
      mergeCell: denseSummary.value?.mergeCell ?? 0,
      // Build DEM / Orthophoto Frame Auto: the project CRS where the dialog would open on it.
      georeferenced: !!canGeoreference.value,
      ...(autoPairing
        ? {
            posedImageCount: posedImageCount?.value ?? 0,
            video: datasetProfile.value.kind === 'video',
            images: kpImageCount?.value ?? 0,
          }
        : {}),
    })
    if (autoPairing) log(`Match Features pairing is automatic → ${settings.strategy}`, 'info', 'Workflow')
    if (WORKFLOW_BLOCK_BY_ID.get(type)?.tool) return runToolBlock(type, settings, context, rawSettings)
    if (type === 'image-quality') return runImageQualityBlock(settings)
    if (type === 'mask-rules') return runAutoMask({ ...settings, imageIds: images.value.map((img) => img.id) })
    if (type === 'gradual-selection' || type === 'optimize-cameras') return runModelBlock(type, settings)
    const targets =
      type === 'detect-features'
        ? settings.overwrite
          ? [...images.value]
          : images.value.filter((img) => img.kpStatus !== 'done')
        : []
    const before =
      type === 'detect-features' ? new Map(targets.map((img) => [img.uuid, img.kpRev ?? 0])) : workflowOutputToken(type)

    let result
    if (type === 'detect-features') result = await runDetect(settings)
    else if (type === 'match-features') result = await runMatch(settings)
    else if (type === 'reconstruct') result = await runReconstruct(settings)
    else if (type === 'compute-depth') result = await runComputeDepthMaps(settings)
    else if (type === 'dense') result = await runDensify(settings)
    else if (type === 'gen-dem') result = await runGenerateDem(settings)
    else if (type === 'gen-ortho') result = await runGenerateOrtho(settings)
    else if (type === 'gen-mesh')
      result = await runGenerateMesh(meshFromChain(textureLater(settings, context), context))
    else if (type === 'texture-mesh') result = await runTextureBlock(settings, context)
    else throw new Error(`Workflow block is not automated: ${type}`)

    if (result?.ok === false || result?.unchanged) return result
    const changed =
      type === 'detect-features'
        ? targets.every((img) => img.kpStatus === 'done' && (img.kpRev ?? 0) !== before.get(img.uuid))
        : workflowOutputToken(type) !== before
    if (!changed) {
      return {
        ok: false,
        cancelled: false,
        reason: `${WORKFLOW_BLOCK_BY_ID.get(type)?.label ?? type} did not replace its output`,
      }
    }
    // A fresh dense cloud or mesh restarts the cleanup chain from it.
    if (type === 'dense') context.cloudId = workflowOutputToken('dense')?.id ?? null
    if (type === 'gen-mesh') context.meshId = workflowOutputToken('gen-mesh')?.id ?? null
    return { ok: true, cancelled: false }
  }

  // Build Mesh leaves the texture to a Texture Mesh block later in the run, which
  // textures (and may decimate first) the mesh it makes.
  function textureLater(settings, context) {
    if (!settings.texture || !context.later?.includes('texture-mesh')) return settings
    log('Build Mesh: the Texture Mesh block later in this workflow textures the mesh', 'info', 'Workflow')
    return { ...settings, texture: null }
  }

  // The chain a run's tool blocks work along: the cloud / mesh the previous block of
  // this run produced, else the main one, else the newest one. Never the viewer
  // selection, so a replayed chain does not depend on clicks.
  function chainSource(kind, context) {
    const list = clouds.value.filter((c) => c.kind === kind && c.count > 0)
    const id = kind === 'mesh' ? context.meshId : context.cloudId
    const main = (kind === 'mesh' ? mainMeshCloud : mainDenseCloud).value
    // A section's slice is never the fallback: it is a side product, not the chain's cloud.
    const unsliced = list.filter((c) => !c.section)
    return (
      list.find((c) => c.id === id) ?? unsliced.find((c) => c.id === main?.id) ?? unsliced[unsliced.length - 1] ?? null
    )
  }
  // Build Mesh meshes the chain's cloud when a cleanup block produced one (and it
  // still has normals); otherwise the dialog's own default source.
  function meshFromChain(settings, context) {
    const id = context.cloudId
    return id && meshSources.value.some((s) => s.id === id) ? { ...settings, sourceId: id } : settings
  }

  // Image quality as a block: the dialog's scoring behind the shared bar, then its verdicts
  // at the block's threshold, the flagged photos filed in the dialog's image group.
  async function runImageQualityBlock({ rescore, minRelative, group }) {
    if (!images.value.length) return { ok: false, cancelled: false, reason: 'Image Quality: no photos to score' }
    const ids = images.value.filter((img) => rescore || img.quality?.sharpness == null).map((img) => img.id)
    if (ids.length) {
      const opened = progress.open(
        msg('progress.title.imageQuality'),
        ids.length,
        () => cancelWorkers('image quality cancelled'),
        { unit: 'images', source: 'Images' },
      )
      if (!opened) return { ok: false, cancelled: false, reason: 'Another run is in progress' }
      let ok = false,
        cancelled
      try {
        await imagesStore.estimateImageQuality(ids, {
          onProgress: (d, t) => progress.report(d, t, msg('progress.label.scoringImages')),
          isCancelled: () => progress.aborted.value,
        })
        cancelled = progress.aborted.value
        ok = !cancelled
      } catch (err) {
        cancelled = progress.aborted.value
        if (!cancelled) {
          log(`Scoring image quality failed: ${err?.message ?? err}`, 'error', 'Images')
          return { ok: false, cancelled: false, reason: `Image Quality: ${err?.message ?? err}` }
        }
      } finally {
        await progress.close(ok)
      }
      if (cancelled) return { ok: false, cancelled: true, reason: 'Cancelled' }
    } else log('Image quality: every photo has its score already; judged on those', 'info', 'Images')
    const scored = images.value.filter((img) => img.quality?.sharpness != null)
    const verdicts = qualityVerdicts(
      scored.map((img) => ({ id: img.id, ...img.quality })),
      { minRelative, duplicates: imagesStore.imageDuplicates() },
    )
    const flagged = verdicts.filter((v) => !v.ok).map((v) => v.id)
    const groupName = tx(msg('toast.lowQualityGroup'))
    if (group && flagged.length) imagesStore.createImageGroup({ name: groupName, imageIds: flagged })
    const detail = `${flagged.length.toLocaleString('en')} of ${scored.length.toLocaleString('en')} photos flagged`
    log(
      `Image quality: ${detail} (sharper than ${Math.round(minRelative * 100)}% of the median, and well exposed, ` +
        `passes, as does the sharpest of photos with nearly the same view)${group && flagged.length ? `; filed in the image group "${groupName}"` : ''}`,
      'info',
      'Images',
    )
    return { ok: true, cancelled: false, detail }
  }

  // Gradual selection and Optimize cameras as blocks: the request their dialogs emit, on the
  // main sparse model, which they edit in place (stores/reconstruction/cloudEdits.js).
  async function runModelBlock(type, settings) {
    const label = WORKFLOW_BLOCK_BY_ID.get(type).label
    const model = mainSparseCloud.value
    if (!model) return { ok: false, cancelled: false, reason: `${label}: no sparse model to work on` }
    let selected = 0
    if (type === 'gradual-selection') {
      // What the dialog counts before Run: no point selected is nothing to do, not a failure.
      const metrics = await sparseMetrics(packSparseCloud(model).result)
      selected = selectedSparseIndices(metrics, settings).length
      if (!selected) return { ok: true, cancelled: false, detail: 'Kept every tie point: none was selected' }
      if (model.points.length - selected < 6)
        return { ok: false, cancelled: false, reason: `${label}: it would leave fewer than six tie points` }
    }
    const result = await runEditClouds({
      mode: type === 'gradual-selection' ? 'sparse' : 'optimize',
      sourceIds: [model.id],
      settings: { ...settings, createdAt: model.createdAt },
    })
    if (result?.cancelled) return result
    if (result?.ok === false || mainSparseCloud.value === model)
      return {
        ok: false,
        cancelled: false,
        reason: result?.reason || `${label} did not change the model (see the log)`,
      }
    return {
      ok: true,
      cancelled: false,
      detail:
        type === 'gradual-selection'
          ? `${selected.toLocaleString('en')} tie points removed`
          : `Cameras refined (${settings.refine})`,
    }
  }

  // Tools-tab edits as blocks (core/workflow.js `tool`): the same request the dialog
  // emits, on the chain's cloud or mesh. The new derived cloud continues the chain.
  async function runToolBlock(type, settings, context, rawSettings = {}) {
    const spec = WORKFLOW_BLOCK_BY_ID.get(type)
    const { kind, mode } = spec.tool
    const source = chainSource(kind === 'mesh' ? 'mesh' : 'dense', context)
    if (!source)
      return {
        ok: false,
        cancelled: false,
        reason: `${spec.label}: no ${kind === 'mesh' ? 'mesh' : 'dense cloud'} to work on`,
      }
    let request = { settings, sourceIds: [source.id] }
    // An automatic voxel cell on an imported cloud is its own spacing (the core's),
    // not the dense run's merge cell, which is in the model's units (FilterCloudModal).
    if (type === 'filter-cloud' && source.imported && !(Number(rawSettings.voxelCell) > 0))
      request = { ...request, settings: { ...settings, voxel: { ...settings.voxel, cell: 0 } } }
    if (type === 'estimate-normals') request = { ...request, settings: normalsSettings(settings, source) }
    if (type === 'align-icp') {
      const { reference, ...rest } = settings
      const matches = clouds.value.filter(
        (c) =>
          c.id !== source.id &&
          (c.kind === 'dense' || c.kind === 'mesh') &&
          c.count > 0 &&
          (c.name ?? '') === reference,
      )
      if (matches.length !== 1) {
        return {
          ok: false,
          cancelled: false,
          reason: matches.length
            ? `${spec.label}: ${matches.length} clouds are named “${reference}” — rename one`
            : `${spec.label}: no cloud or mesh is named “${reference}”`,
        }
      }
      request = {
        sourceIds: [source.id, matches[0].id],
        settings: { ...rest, unitLabel: source.imported ? 'file units' : 'model units' },
      }
    }
    if (type === 'classify-ground') {
      const r = await cloudToolRequests.groundRequest(request)
      if (r.reason) return { ok: false, cancelled: false, reason: `${spec.label}: ${render(r.reason)}` }
      if (r.note) log(r.note, 'info', 'Products')
      request = r.request
    }
    let download = 'none'
    if (type === 'cloud-section') {
      download = settings.download
      const r = await cloudToolRequests.sectionRequest(source, settings)
      if (r.reason) return { ok: false, cancelled: false, reason: `${spec.label}: ${r.reason}` }
      request = { ...request, settings: r.settings }
    }
    if (type === 'decimate-mesh') {
      const target = settings.targetTriangles ?? Math.round(source.count * settings.targetRatio)
      if (!(target >= 4 && target < source.count)) {
        return {
          ok: true,
          cancelled: false,
          detail: `Kept ${source.name ?? 'the mesh'}: already at or below the target`,
        }
      }
    }
    // Named as the tool's dialog names its result, in the interface language, so a
    // project holds one name for the same step however it was run.
    const sourceName = source.name ?? tx(msg(kind === 'mesh' ? 'decimateMesh.mesh' : 'common.cloud'))
    const resultKey = {
      'filter': 'filterCloud.resultName',
      'normals': 'normals.resultName',
      'icp': 'alignIcp.resultName',
      'classify-ground': 'classifyGround.name',
      'section': 'cloudSection.resultName',
      'mesh-clean': 'cleanMesh.resultName',
      'mesh-smooth': 'smoothMesh.resultName',
      'mesh-decimate': 'decimateMesh.resultName',
    }[mode]
    const classified = settings.aboveGround?.vegetation || settings.aboveGround?.buildings ? 'yes' : 'no'
    const before = new Set(clouds.value.map((c) => c.id))
    const result = await runEditClouds({
      ...request,
      mode,
      name: tx(msg(resultKey, { name: sourceName, classified })),
    })
    if (result?.ok === false || result?.cancelled) {
      return result?.cancelled
        ? result
        : { ok: false, cancelled: false, reason: result?.reason || `${spec.label} produced no result (see the log)` }
    }
    const made = clouds.value.find((c) => !before.has(c.id) && c.kind === source.kind)
    if (!made) return { ok: false, cancelled: false, reason: `${spec.label} produced no result (see the log)` }
    if (kind === 'mesh') context.meshId = made.id
    else if (mode !== 'section') context.cloudId = made.id
    // The slice is a side product: the chain keeps the cloud it was cut from.
    if (mode === 'section') cloudToolRequests.downloadSectionProfile(made, request.settings, download)
    return {
      ok: true,
      cancelled: false,
      detail: `${made.name ?? 'Result'}: ${made.count.toLocaleString('en-US')} ${kind === 'mesh' ? 'triangles' : 'points'}`,
    }
  }
  // Estimate Normals' "auto" orientation, as its dialog resolves it: towards the
  // cameras for a computed cloud, up (+Z) for an imported one.
  function normalsSettings({ k, orient }, source) {
    const cameras = mainSparseCloud.value?.cameras ?? new Map()
    const kind = orient === 'auto' ? (!source.imported && cameras.size ? 'cameras' : 'up') : orient
    if (kind === 'cameras' && cameras.size) {
      const points = new Float64Array(cameras.size * 3)
      let i = 0
      for (const cam of cameras.values()) points.set(cameraCenter(cam), 3 * i++)
      return { k, orient: { kind: 'viewpoints', points } }
    }
    if (kind === 'existing') return { k, orient: { kind: 'existing' } }
    return { k, orient: { kind: 'up', up: [0, 0, 1] } }
  }

  // A Quality Gate's value, from the same health snapshot the Quality Report shows.
  // Dense points counts the chain's cloud: after a filter, the filtered one.
  async function measureGateMetric(metric, context = {}) {
    if (!GATE_METRIC_BY_ID.has(metric)) return null
    const counts = {
      sparsePoints: mainSparseCloud.value?.points?.length ?? null,
      densePoints: chainSource('dense', context)?.count ?? null,
    }
    if (metric === 'sparsePoints' || metric === 'densePoints') return gateMetricValue(metric, counts)
    const { rows } = await computeHealth()
    return gateMetricValue(metric, { rows, ...counts })
  }

  // Texture Mesh: the chain's mesh (a Build Mesh or cleanup block's output, textured
  // already or not: Build Mesh textures by default, and the block textures it again with
  // its own settings, as the dialog does), else the newest untextured one, else the main
  // mesh; decimated first when asked and larger than the target.
  async function runTextureBlock({ decimateTo, ...settings }, context = {}) {
    const meshes = clouds.value.filter((c) => c.kind === 'mesh' && c.count > 0)
    const untextured = meshes.filter((c) => !c.texture)
    let source =
      meshes.find((c) => c.id === context.meshId) ??
      untextured.find((c) => c.id === mainMeshCloud.value?.id) ??
      untextured[untextured.length - 1] ??
      meshes.find((c) => c.id === mainMeshCloud.value?.id)
    if (!source) return { ok: false, cancelled: false, reason: 'Texture Mesh: no mesh to texture' }
    if (decimateTo > 0 && source.count > decimateTo) {
      const before = new Set(clouds.value.map((c) => c.id))
      const dec = await runEditClouds({
        mode: 'mesh-decimate',
        sourceIds: [source.id],
        settings: { targetTriangles: decimateTo, preserveBoundary: true },
        name: tx(msg('decimateMesh.resultName', { name: source.name })),
      })
      if (dec?.ok === false) return dec
      source = clouds.value.find((c) => c.kind === 'mesh' && !before.has(c.id)) ?? source
    }
    return runTextureMesh({
      sourceId: source.id,
      settings,
      name: tx(msg('textureMesh.resultName', { name: source.name })),
    })
  }

  function workflowOutputToken(type) {
    if (type === 'match-features') return matchRun.value
    if (type === 'reconstruct') return mainSparseCloud.value
    if (type === 'compute-depth') return depthMaps.value
    if (type === 'dense') return builtMain(mainDenseCloud)
    if (type === 'gen-dem') return dem.value
    if (type === 'gen-ortho') return ortho.value
    if (type === 'gen-mesh') return builtMain(mainMeshCloud)
    if (type === 'texture-mesh') return [...clouds.value].reverse().find((c) => c.kind === 'mesh' && c.texture) ?? null
    return null
  }

  const workflowRunner = useWorkflowRunner({
    state: workflowState,
    runAutomated: runAutomatedWorkflowBlock,
    measure: measureGateMetric,
    cancelAutomated: cancelRun,
    openInteractive,
    recordRun: recordWorkflowRun,
    onLog: log,
    checkSources: checkImageSources,
  })
  const {
    running: workflowRunning,
    pause: workflowPause,
    statuses: workflowStatuses,
    currentBlockId: workflowCurrentBlockId,
  } = workflowRunner

  function addNewWorkflow() {
    addWorkflow(createWorkflow('Untitled workflow'))
  }
  // New projects clear the project stores without going through restore(). Opening
  // the builder must initialize its canvas as well as opening the dialog.
  watch(workflowBuilderOpen, (open) => {
    if (open) workflowsStore.ensureWorkflow()
  })
  function onWorkflowUpdate({ id, patch }) {
    updateWorkflow(id, patch)
  }
  function closeWorkflowBuilder() {
    if (!workflowRunning.value) {
      workflowRunner.respond('dismiss')
      workflowBuilderOpen.value = false
    }
  }
  function onWorkflowRun({ workflow, fromIndex, onlyIds }) {
    workflowRunner.start(workflow, { fromIndex, onlyIds: onlyIds ? new Set(onlyIds) : null })
  }
  // A dialog's own steps (Field Check, Rebuild Outdated) through the runner, without a
  // stored workflow. A preflight error the dialog did not foresee is logged and cleared,
  // since no builder is open to show it. → whether every step completed.
  async function runUnstored(workflow, label) {
    const ok = await workflowRunner.start(workflow)
    if (!ok && workflowRunner.pause.value?.kind === 'blocked') {
      log(`${label} failed: ${render(workflowRunner.pause.value.message)}`, 'error', 'Workflow')
      workflowRunner.respond('dismiss')
    }
    return ok
  }
  // Reconstruct ▸ Field Check's Run (FieldCheckModal.vue): its steps, then the Coverage map.
  async function runFieldCheck(settings) {
    const ok = await runUnstored(fieldCheckWorkflow(settings), 'Field Check')
    if (ok) openInteractive('eval-coverage')
    return ok
  }
  // Reconstruct ▸ Rebuild Outdated's Run (RebuildModal.vue): { kinds, names, replace }.
  async function runRebuild(request) {
    const ok = await runUnstored(await rebuildWorkflow(request), 'Rebuild Outdated')
    if (ok) showToast(t('rebuild.done', { n: request.kinds.length }), { detail: request.names?.join(', ') })
    return ok
  }

  return {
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
  }
}
