// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createRigModel } from '../../core/sfm/rigModel.js'
import { runBasis, editedSummary } from '../../core/sfm/runBasis.js'
import { fixedHoldBits } from '../../core/sfm/selfCalHolds.js'
import { isStreamed, streamedRefusal, anyCloudBounds, STREAMED_ICP_SAMPLE_POINTS } from '../../core/lod/streamed.js'
import { lodFileNames } from '../../core/lod/cloudSource.js'
import { markRaw, ref, toRaw, watch } from 'vue'
import { DECIMATE_MESH_DEFAULTS } from '../../core/defaults.user.js'
import { createEditHistory } from '../../core/editHistory.js'
import { rawTexture } from './meshTexture.js'
import { classifyOnPool } from './classifyRun.js'
import { facePages, regroupByPage } from '../../core/products/texture/carry.js'
import { hasDistortion } from '../../core/sfm/distortion.js'
import { makeFrameModelResolver, calibrationSnapshot } from '../../core/sfm/displayFrame.js'
import { packSparseCloud, unpackReconstructionResult } from '../../core/sfm/resultCodec.js'
import {
  refineSparse as workerRefineSparse,
  optimizeSparse as workerOptimizeSparse,
  anchorSparse as workerAnchorSparse,
  editCloud as workerEditCloud,
  isAbort,
  POOL_SIZE,
} from '../../workers/computeClient.js'
import { pluralize } from '../../core/textFormat.js'
import { stampOf } from '../../core/products/productSet.js'
import { planCloudSlabs, gatherPoints } from '../../core/products/cloudSlabs.js'
import { planMeshBlocks, blockMesh, joinBlocks, BLOCK_HEADROOM } from '../../core/products/meshBlocks.js'
import { cloudBounds, estimateSpacing } from '../../core/products/cloudEdit.js'
import { CLOUD_EDIT_TUNING } from '../../core/tuning.js'
import { editCommand } from '../../core/help/consoleEdits.js'
import { msg, render } from '../../core/i18n/index.js'
import { t } from '../../composables/useI18n.js'
import { progressShare } from '../../core/runSteps.js'

// Sizes that decide how an edit runs (core/tuning.js CLOUD_EDIT_TUNING says why).
const {
  streamedCropMaxPoints: STREAMED_CROP_MAX_POINTS,
  splitMinPoints: SPLIT_MIN_POINTS,
  splitPointsPerWorker: SPLIT_POINTS_PER_WORKER,
  decimateSplitMinTriangles: DECIMATE_SPLIT_MIN_TRIANGLES,
  splitTrianglesPerWorker: SPLIT_TRIANGLES_PER_WORKER,
  streamedReferenceMaxPoints: STREAMED_REFERENCE_MAX_POINTS,
  undoSteps: CLOUD_UNDO_STEPS,
  undoBytes: CLOUD_UNDO_BYTES,
  undoStreamedSteps: CLOUD_UNDO_STREAMED_STEPS,
} = CLOUD_EDIT_TUNING
// Edits a streamed cloud takes as it is (core/lod/transform.js); the rest need a crop.
const STREAMED_EDIT_MODES = new Set(['crop', 'mask', 'classify', 'filter', 'classify-ground', 'transform'])
// Edits that run over the worker pool on a large source; the rest take one worker.
const SPLIT_EDIT_MODES = new Set(['filter', 'normals', 'classify-ground', 'mesh-decimate'])

// Tools-tab edits (`editClouds` modes, dispatched by workers/ops/cloud.js):
// Mesh ▾ tools read a mesh (mesh-sample turns it into a dense cloud) …
const MESH_EDIT_MODES = new Set(['mesh-clean', 'mesh-smooth', 'mesh-decimate', 'mesh-crop', 'mesh-sample'])
// … these take [source, reference], where the reference may be a cloud or a mesh …
const REFERENCE_MODES = new Set(['icp', 'distance'])
// … and these produce a replacement view of their source (a cleaned, cut, aligned or
// recoloured copy), so the source is hidden like a selection edit's, and the result is
// not left underneath it. A section's slice stays a side product beside its cloud.
const REPLACES_SOURCE_VIEW = new Set([
  'filter',
  'crop',
  'merge',
  'transform',
  'icp',
  'distance',
  'normals',
  'classify-ground',
  'mesh-clean',
  'mesh-smooth',
  'mesh-decimate',
  'mesh-crop',
  'mesh-sample',
])
// The edits whose result keeps its source's points and fields, and so its colouring
// (a classified cloud stays coloured by class after a crop or a move).
const KEEPS_SOURCE_STYLE = new Set([
  'filter',
  'crop',
  'transform',
  'icp',
  'normals',
  'mesh-clean',
  'mesh-smooth',
  'mesh-decimate',
  'mesh-crop',
])
const copyStyle = (style) => JSON.parse(JSON.stringify(style))

// What Classify Points ran on a cloud, for the Quality Report's methods (saved with the
// cloud; absent on any other cloud, and on clouds classified before it was recorded).
const classifiedBy = (settings) => ({
  ground: true,
  vegetation: !!settings.aboveGround?.vegetation,
  buildings: !!settings.aboveGround?.buildings,
})

// Tools-tab cloud and mesh edits, split out of useReconstructionStore: every
// `editClouds` mode runs in the cloud-edit worker (workers/ops/cloud.js) and adds a
// derived cloud — non-destructive — except the sparse refinements (gradual
// selection, optimize cameras), which replace the main model and retire what was
// built on it.
//
// Deps are the store's own refs and helpers; the store keeps the state.
// The bar's share of reading a streamed source or reference before an alignment or a
// distance (a guess: a read of a few million points, against the worker's iterations).
const READ_SHARE = 0.2

// The catalogue name each edit's dialog gives its result ('{name} (filtered)' …).
const RESULT_NAME_KEYS = {
  'filter': 'filterCloud.resultName',
  'normals': 'normals.resultName',
  'classify-ground': 'classifyGround.name',
  'transform': 'transformCloud.resultName',
  'icp': 'alignIcp.resultName',
  'distance': 'cloudDistance.resultName',
  'section': 'cloudSection.resultName',
  'crop': 'cropCloud.resultName',
  'mesh-clean': 'cleanMesh.resultName',
  'mesh-smooth': 'smoothMesh.resultName',
  'mesh-decimate': 'decimateMesh.resultName',
  'mesh-crop': 'cropCloud.resultName',
  'mesh-sample': 'dialog.sampleMesh.name',
}

export function createCloudEdits({
  lastModelChange = null,
  clouds,
  healthDirty,
  imagesStore,
  invalidateSparseDependents,
  log,
  mainSparseCloud,
  makeCloudId,
  save,
  projects,
  reconStatus,
  selectedCloudId,
  summary,
  surveyConstraintInput,
  demHoldInput = async () => null,
  upsertSparseCloud,
  sensors,
  extractCloudPoints = null,
  carryFrameStamps = null,
  editStreamedCloud = null,
}) {
  // ── Undo and redo of point edits (core/editHistory.js) ───────────────────────
  // A selection edit in the 3D view (delete, keep, classify) can be undone: an edit of
  // a working copy keeps the points it replaced ('replace'), the first edit of a
  // computed or imported cloud the copy it made ('fork': undoing removes the copy and
  // shows the source again). For this session, within the history's memory cap. A
  // restored resident cloud has no octree: it is built again, as after any edit
  // (cloudLod.js). A streamed cloud's step keeps the cloud it replaced, octree and all
  // ('swap'): its files stay on disk while the step is held (heldLodFiles, which the
  // octree pruning keeps), so undo puts it back as it was, with nothing to rebuild.
  const history = createEditHistory({
    maxEntries: CLOUD_UNDO_STEPS,
    maxBytes: CLOUD_UNDO_BYTES,
    limits: [{ match: (e) => !!e.streamed, max: CLOUD_UNDO_STREAMED_STEPS }],
  })
  // The octree files the held steps keep alive (cloudLod.js prune keeps them too).
  const heldLodFiles = () =>
    history.entries().flatMap((e) => (e.streamed && e.cloud?.lod ? lodFileNames(e.cloud.lod) : []))
  // { undo, redo }: what the next step each way would undo or redo (a message), or null.
  const cloudHistory = ref({ undo: null, redo: null })
  // Cloud edits in flight. An undo or redo waits for them: an edit writes a result
  // computed from the cloud as it found it, over whatever an undo put back meanwhile.
  const cloudEditsRunning = ref(0)
  // A step whose cloud was removed goes. An 'unfork' stays: it is the redo of an undone
  // fork, and the copy it holds is out of the clouds on purpose (the redo puts it back,
  // whether or not its source is still there).
  const syncHistory = () => {
    history.filter((e) => clouds.value.some((c) => c.id === e.cloudId) || e.kind === 'unfork')
    cloudHistory.value = history.peek()
  }
  watch(
    () => projects?.currentProjectId,
    () => {
      history.clear()
      syncHistory()
    },
  )
  watch(() => clouds.value.length, syncHistory)
  const heavyBytes = (c) =>
    [c.pos, c.col, c.nrm, ...Object.values(c.attributes ?? {})].reduce((n, a) => n + (a?.byteLength ?? 0), 0)
  const withoutLod = (c) => {
    const { lod: _lod, ...rest } = c
    return rest
  }
  const flatOf = (c) => ({ count: c.count, pos: c.pos, col: c.col, nrm: c.nrm, attributes: c.attributes })
  // What a step undoes, as a message (the toolbox shows it in the user's language, the
  // log in English).
  const editLabel = (mode, keepSelected) =>
    msg(`view3d.history.${mode === 'classify' ? 'classify' : keepSelected ? 'keep' : 'delete'}`)

  // Undo (or redo, the same swap) one step. → the cloud now shown, or null.
  async function stepCloudHistory(direction) {
    if (cloudEditsRunning.value > 0) return null
    const entry = direction === 'undo' ? history.takeUndo() : history.takeRedo()
    if (!entry) return null
    const back = direction === 'undo' ? (e) => history.undone(e) : (e) => history.redone(e)
    let shown = null
    if (entry.kind === 'swap') {
      // A streamed cloud: the held one goes back in the current one's place.
      const i = clouds.value.findIndex((c) => c.id === entry.cloudId)
      if (i >= 0) {
        const current = clouds.value[i]
        const next = [...clouds.value]
        next.splice(i, 1, entry.cloud)
        clouds.value = next
        selectedCloudId.value = entry.cloud.id
        shown = entry.cloud
        back({ ...entry, cloudId: entry.cloud.id, cloud: current })
      }
    } else if (entry.kind === 'replace') {
      const current = clouds.value.find((c) => c.id === entry.cloudId)
      if (current) {
        shown = replaceDerivedCloud(current, flatOf(entry.cloud))
        back({ ...entry, cloud: current, bytes: heavyBytes(current) })
      }
    } else if (entry.kind === 'fork') {
      const copy = clouds.value.find((c) => c.id === entry.cloudId)
      const source = clouds.value.find((c) => c.id === entry.sourceId)
      if (copy) {
        clouds.value = clouds.value.filter((c) => c !== copy)
        if (source) source.visible = true
        selectedCloudId.value = source?.id ?? clouds.value[0]?.id ?? null
        shown = source ?? null
        // A streamed copy keeps its octree (held on disk); a resident one is rebuilt.
        const streamedCopy = isStreamed(copy)
        back({
          kind: 'unfork',
          cloud: streamedCopy ? copy : withoutLod(copy),
          sourceId: entry.sourceId,
          label: entry.label,
          bytes: heavyBytes(copy),
          streamed: streamedCopy,
        })
      }
    } else if (entry.kind === 'unfork') {
      const source = clouds.value.find((c) => c.id === entry.sourceId)
      const copy = { ...entry.cloud, createdAt: Date.now(), visible: true }
      clouds.value = [...clouds.value, copy]
      if (source) source.visible = false
      selectedCloudId.value = copy.id
      shown = copy
      back({
        kind: 'fork',
        cloudId: copy.id,
        sourceId: entry.sourceId,
        label: entry.label,
        bytes: 0,
        streamed: entry.streamed,
      })
    }
    syncHistory()
    if (!shown) {
      log(`Nothing to ${direction}: the cloud was removed`, 'warn', 'Products')
      return null
    }
    log(
      `${direction === 'undo' ? 'Undid' : 'Redid'}: ${render(entry.label)} ("${shown.name}", ${shown.count.toLocaleString('en')} points)`,
      'info',
      'Products',
      {
        channel: 'activity',
        command: direction === 'undo' ? editCommand('cloud undo', []) : editCommand('cloud redo', []),
      },
    )
    await save()
    return shown
  }
  const undoCloudEdit = () => stepCloudHistory('undo')
  const redoCloudEdit = () => stepCloudHistory('redo')

  // ── Cloud editing (crop / filter / merge) ────────────────────────────────────

  // Add a cloud produced by an edit. Always a NEW cloud — editing is
  // non-destructive, so the source stays exactly as it was and the user can compare
  // or discard. Flagged `derived: true` so upsertDenseCloud never replaces it with a
  // re-fuse's output (the same protection `imported` gives an imported cloud, for
  // the same reason: neither is the densify stage's own slot). `imported` is
  // INHERITED from the source, because that flag is what sorts the sidebar into
  // Products vs Reference Data — a crop of imported evidence is still evidence.
  // `from`: the clouds it was made from (basedOn: it is outdated once one is rebuilt).
  function addDerivedCloud(flat, { name, imported = false, from = [] }) {
    const cloud = {
      id: makeCloudId(),
      name,
      kind: 'dense',
      createdAt: Date.now(),
      derived: true,
      ...(from.length ? { basedOn: from.map(stampOf) } : {}),
      ...(imported ? { imported: true } : {}),
      cameras: markRaw(new Map()),
      count: flat.count,
      pos: markRaw(flat.pos),
      ...(flat.attributes ? { attributes: markRaw(flat.attributes) } : {}),
      col: flat.col ? markRaw(flat.col) : null, // markRaw(null) throws (Vue 3.5)
      ...(flat.nrm ? { nrm: markRaw(flat.nrm) } : {}),
    }
    clouds.value.push(cloud)
    selectedCloudId.value = cloud.id
    return cloud
  }

  // A Mesh ▾ tool's output: like addDerivedCloud, a NEW mesh flagged `derived`, so
  // upsertMeshCloud (a re-mesh) never replaces it.
  function addDerivedMesh(flat, { name, imported = false, from = [] }) {
    const cloud = {
      id: makeCloudId(),
      name,
      kind: 'mesh',
      createdAt: Date.now(),
      derived: true,
      ...(from.length ? { basedOn: from.map(stampOf) } : {}),
      ...(imported ? { imported: true } : {}),
      cameras: markRaw(new Map()),
      count: flat.count,
      nVerts: flat.nVerts,
      pos: markRaw(flat.pos),
      idx: markRaw(flat.idx),
      col: flat.col ? markRaw(flat.col) : null, // markRaw(null) throws (Vue 3.5)
      // A textured mesh (reconstruction/meshTexture.js): per-vertex UVs + atlas pages.
      ...(flat.uv && flat.texture ? { uv: markRaw(flat.uv), texture: rawTexture(flat.texture) } : {}),
    }
    clouds.value.push(cloud)
    selectedCloudId.value = cloud.id
    return cloud
  }

  // A mesh tool's result on a textured source keeps the texture when the tool kept the
  // triangles' UVs and pages (crop, clean, smooth): regroup its faces by page and share
  // the source's atlas, or take the one the tool returned (a clean adds a page for the
  // patches it closed). Otherwise say why it is gone.
  function carryTexture(source, edited, mode) {
    if (!(source?.uv && source.texture)) return edited
    const regrouped = edited.uv ? regroupByPage(edited) : null
    if (regrouped) {
      const atlas = edited.texture ?? source.texture
      return {
        ...edited,
        idx: regrouped.idx,
        texture: { data: atlas.data, pages: atlas.pages, groups: regrouped.groups },
      }
    }
    const why =
      mode === 'mesh-decimate'
        ? 'decimation merges triangles, so the photo texture cannot follow'
        : edited.uv
          ? 'some of its triangles have no page in the texture'
          : 'this tool does not keep it'
    log(
      `Mesh edit: the result has no texture (${why}); texture it again with Tools ▸ Mesh ▸ Texture`,
      'warn',
      'Products',
    )
    const { uv: _uv, page: _page, ...plain } = edited
    return plain
  }

  // Swap a derived cloud's buffers for an edited result, keeping its identity
  // (id/name/flags/style). A new object, like upsertSparseCloud, so the viewer
  // and the sidebar see the change by reference.
  function replaceDerivedCloud(snapshot, flat) {
    // Re-read by id: the edit awaited the worker, and a rename/restyle made
    // meanwhile must survive while a removal must not resurrect the cloud.
    const idx = clouds.value.findIndex((c) => c.id === snapshot.id)
    if (idx < 0) return null
    // The octree (`lod`) described the old points: the new ones get their own, built
    // again in the background (reconstruction/cloudLod.js), and the old files are
    // pruned once no cloud names them.
    const { attributes: _a, nrm: _n, lod: _l, ...rest } = clouds.value[idx]
    const cloud = {
      ...rest,
      createdAt: Date.now(),
      count: flat.count,
      pos: markRaw(flat.pos),
      ...(flat.attributes ? { attributes: markRaw(flat.attributes) } : {}),
      col: flat.col ? markRaw(flat.col) : null, // markRaw(null) throws (Vue 3.5)
      ...(flat.nrm ? { nrm: markRaw(flat.nrm) } : {}),
    }
    clouds.value.splice(idx, 1, cloud)
    selectedCloudId.value = cloud.id
    return cloud
  }

  // Crop / filter / merge / mask dense clouds in the worker. `sourceIds` are cloud ids
  // (one for crop/filter/mask, two or more for merge); `settings` is already in the
  // core/products/cloudEdit.js shape (the modals do the UI→core mapping in run()).
  //
  // Disposable copies are transferred to the worker. The source buffers remain
  // attached throughout, including when Cancel hard-terminates the worker.
  // Re-solve the MAIN sparse model in the worker and commit the result in place —
  // gradual selection and Optimize cameras (Tools ▸ Model ▾). Both work on a
  // disposable packed copy, are held to the same survey evidence (GCP anchors +
  // camera priors), and on success retire every computed dependent (depth maps,
  // dense, DEM/ortho…) through invalidateSparseDependents. A project switch or a
  // set-as-main mid-run supersedes the edit and leaves the model as it was.
  //   run(packed, { gcps, cameraPriors, detectScaleFactor }) → worker result (packed)
  //   describe(result) → the log line's middle part
  //   calibrationOf(result) → the edited model's calibration, or null to keep the one it had
  // A result's name when the caller gives none (a workflow block, a script): the name
  // its dialog would give it, in the UI language.
  function resultName(mode, source, settings = {}) {
    const key = RESULT_NAME_KEYS[mode]
    if (mode === 'classify-ground')
      return t(key, {
        name: source.name,
        classified: settings.aboveGround?.vegetation || settings.aboveGround?.buildings ? 'yes' : 'no',
      })
    return key ? t(key, { name: source.name }) : `${source.name} (${mode})`
  }

  // Cancel ends the workers (computeClient cancelRun): the edit stopped, it did not
  // fail. → true when `err` was the cancel, logged as such, with the status set back
  // (`status` null: left as it is).
  function editCancelled(err, what, { area = 'Products', status = 'idle' } = {}) {
    if (!isAbort(err)) return false
    log(`${what} cancelled`, 'info', area)
    if (status != null) reconStatus.value = status
    return true
  }

  async function refineMainSparse({
    label,
    sourceId,
    createdAt,
    run,
    describe,
    calibrationOf = null,
    keepSummary = false,
    onProgress = null,
  }) {
    const original = mainSparseCloud.value
    if (!original || original.id !== sourceId || original.createdAt !== createdAt) return null
    const projectId = projects.currentProjectId
    const statusBefore = reconStatus.value
    reconStatus.value = 'running'
    try {
      // Do not transfer: compact tracks may share the live model's buffers.
      const packed = packSparseCloud(original).result
      const survey = await surveyConstraintInput({ marks: 'pinhole' })
      // The re-solve keeps what Sparse Model held the model to: the reference DEM (its
      // grid sampled again from the request the model keeps, in the held frame) and a
      // multispectral rig (its offsets as the model's cameras have them now).
      const hold = original.heldFrame
      let demHold = null
      if (hold?.request) {
        const input = await demHoldInput(hold.request, survey)
        if (input) {
          const { scale, R, t } = hold.sim
          demHold = { ...input, sim: { scale, R, t } }
        }
      }
      if (hold && !demHold)
        log(
          `${label}: the hold to the reference DEM the model was solved with cannot be rebuilt here, so this ` +
            're-solve is held to the GCPs and camera positions only (Georeference ▸ Hold to a reference DEM runs it again)',
          'warn',
          'Sparse',
        )
      const basis = runBasis({ summary: summary.value, model: original, images: imagesStore.images })
      const rig = basis.rig ? rigForCameras(original.cameras) : null
      if (basis.recomputed)
        log(
          `${label}: the saved model does not record the tie-point weight of its run, so it is taken again from the ` +
            `detection size of its photos (×${basis.gates.detectScaleFactor.toFixed(2)})`,
          'info',
          'Sparse',
        )
      if (projects.currentProjectId !== projectId || mainSparseCloud.value !== original) {
        if (reconStatus.value === 'running') reconStatus.value = statusBefore
        return null
      }
      // One solve with no count to give: the bar says what it is doing.
      onProgress?.(0, 1, msg('progress.label.bundleCameras', { n: original.cameras.size }))
      const result = unpackReconstructionResult(
        await run(packed, {
          gcps: survey.gcps,
          // Not the camera positions the run's control check left out.
          cameraPriors: survey.cameraPriors.filter((p) => !summary.value?.positionsLeftOut?.includes(p.uuid)),
          ...(demHold ? { demHold } : {}),
          ...(rig ? { rig } : {}),
          // Ties weigh one detection pixel, as in the run (core/sfm/baObservations.js).
          detectScaleFactor: basis.gates?.detectScaleFactor ?? null,
        }),
      )
      if (projects.currentProjectId !== projectId || mainSparseCloud.value !== original) {
        // Superseded (project switch / set-as-main mid-run): nothing changed here.
        if (reconStatus.value === 'running') reconStatus.value = statusBefore
        return null
      }
      // An edit of the model, not a recompute: provenance and the user's
      // display choices carry over (a reconstruct deliberately clears `imported`).
      const calibration = calibrationOf ? calibrationOf(result) : null
      upsertSparseCloud(result.cameras, result.points, {
        replaceId: original.id,
        asMain: true,
        name: original.name,
        imported: !!original.imported,
        secondary: !!original.secondary,
        ...(calibration ? { calibration } : {}),
        // Still held to the DEM in the same frame: the georeference places it there.
        ...(demHold ? { heldFrame: hold } : {}),
      })
      const edited = mainSparseCloud.value
      if (edited && original.style !== undefined) edited.style = original.style
      if (edited && original.visible !== undefined) edited.visible = original.visible
      // Same frame: the region and orientation drawn on the model stay with it.
      const carried = edited && carryFrameStamps ? carryFrameStamps(original, edited) : []
      if (carried.length)
        log(`${label}: the ${carried.join(' and ')} carried over to the edited model`, 'info', 'Sparse')
      await invalidateSparseDependents()
      // Calibration defines the canonical observation frame and must survive
      // a re-solve (neither tool frees a radial term). Old run statistics must not
      // masquerade as statistics of the edited cloud.
      // (`keepSummary`: a step of the run that made the model, whose statistics stay.)
      if (!keepSummary) summary.value = editedSummary(summary.value, basis)
      healthDirty.value++
      reconStatus.value = 'done'
      if (!(await save())) {
        log(`${label}: the edited model could not be saved — it will be lost on reload`, 'warn', 'Sparse')
      }
      // Named in the accuracy recorded after the next fit (accuracySnapshot.js).
      if (lastModelChange) lastModelChange.value = `${label}: ${describe(result)}`
      const held = result.constraints ?? {}
      log(
        `${label}: ${describe(result)}; bundle adjustment ${result.costBefore.toFixed(3)} → ${result.costAfter.toFixed(3)} px` +
          (held.gcpAnchors || held.cameraPriors || held.demAnchors
            ? ` (held to ${[
                pluralize(held.gcpAnchors || 0, 'GCP anchor'),
                pluralize(held.cameraPriors || 0, 'camera prior'),
                held.demAnchors ? `${pluralize(held.demAnchors, 'tie point')} on the reference DEM` : '',
              ]
                .filter(Boolean)
                .join(', ')}${held.rig ? '; the camera rig kept' : ''})`
            : held.rig
              ? ' (no survey constraints; the camera rig kept)'
              : ' (no survey constraints)'),
        'success',
        'Sparse',
      )
      if (held.gcpError) log(`${label}: GCP anchoring skipped — ${held.gcpError}`, 'warn', 'Sparse')
      return mainSparseCloud.value
    } catch (err) {
      // A step of a finished run (`keepSummary`): the model stands as the run left it.
      if (keepSummary) {
        log(`${label}: not applied, the model is as the run left it (${err?.message ?? err})`, 'warn', 'Sparse')
        reconStatus.value = statusBefore === 'running' ? 'done' : statusBefore
        return null
      }
      // Nothing was committed: the model stands as it was.
      if (editCancelled(err, label, { area: 'Sparse', status: statusBefore === 'running' ? 'done' : statusBefore }))
        return null
      log(`${label} stopped: ${err?.message ?? err}`, 'error', 'Sparse')
      reconStatus.value = 'error'
      return null
    }
  }

  // The main model's lens join, as dense and the GCP marks read it.
  function currentFrameModel() {
    const own = mainSparseCloud.value?.calibration
    return makeFrameModelResolver({
      calibration: own ? toRaw(own) : null,
      summary: toRaw(summary.value),
      sensors: sensors.value,
    })
  }

  // Every registered camera's whole lens, for Optimize cameras: Brown (k1–k3, p1, p2, b1,
  // b2) or a fisheye's; null for a camera without distortion. A rational lens (k4–k6) the
  // full-lens solve cannot fit: it throws, unless `rational` (focal and principal point
  // only, which hold the lens and need it only to re-derive the views).
  function modelLensByUuid({ rational = false } = {}) {
    const cams = mainSparseCloud.value?.cameras
    if (!cams) return {}
    const frameModel = currentFrameModel()
    const out = {}
    for (const img of imagesStore.images) {
      if (!cams.has(img.uuid)) continue
      const { dist, selfCal } = frameModel(img)
      const brown = (d) => ({
        k1: d?.k1 || 0,
        k2: d?.k2 || 0,
        k3: d?.k3 || 0,
        p1: d?.p1 || 0,
        p2: d?.p2 || 0,
        b1: d?.b1 || 0,
        b2: d?.b2 || 0,
      })
      if (dist && !dist.fisheye && (dist.k4 || dist.k5 || dist.k6)) {
        if (!rational)
          throw new Error(`the lens of ${img.name} is a rational model (k4–k6), which this solve cannot refine`)
        out[img.uuid] =
          selfCal && hasDistortion(selfCal) ? { ...dist, layers: [brown(selfCal), { ...dist }] } : { ...dist }
        continue
      }
      if (dist?.fisheye) {
        out[img.uuid] = { ...dist }
        continue
      }
      if (selfCal && hasDistortion(selfCal)) {
        // An older run's radial correction on top of the sensor's lens: the recorded pixel
        // is the view with the correction, then the lens, put back; the solve starts from
        // their radial terms added and finds the one lens for both.
        const a = brown(dist),
          b = brown(selfCal)
        out[img.uuid] = {
          k1: a.k1 + b.k1,
          k2: a.k2 + b.k2,
          k3: a.k3 + b.k3,
          p1: a.p1,
          p2: a.p2,
          b1: a.b1,
          b2: a.b2,
          layers: [b, ...(dist ? [a] : [])],
        }
      } else out[img.uuid] = dist ? brown(dist) : null
    }
    return out
  }

  // The main model's calibration with each camera's lens replaced by the solved one.
  function calibrationWithLenses(lenses) {
    const frameModel = currentFrameModel()
    const cams = mainSparseCloud.value?.cameras
    const refs = imagesStore.images
      .filter((im) => cams?.has(im.uuid))
      .map((im) => ({ uuid: im.uuid, sensorId: im.sensorId ?? null }))
    const resolve = (im) => {
      const fm = frameModel(im)
      const lens = lenses?.[im.uuid]
      return lens ? { ...fm, dist: hasDistortion(lens) ? lens : null, selfCal: null } : fm
    }
    return calibrationSnapshot({ resolve, images: refs, source: 'run' })
  }

  // Optimize cameras ▸ Best lens model: each variant's RMS and BIC, and the one kept.
  function lensChoiceLine({ chosen, variants, observations, groups }) {
    const shown = variants.map((v) =>
      v.rms == null
        ? `${v.id} failed (${v.error})`
        : `${v.id} RMS ${v.rms.toFixed(3)} px, BIC ${Math.round(v.bic).toLocaleString('en')}`,
    )
    return (
      `Optimize cameras: lens model ${chosen} kept, the lowest BIC over ` +
      `${observations.toLocaleString('en')} observations and ${groups.toLocaleString('en')} camera ` +
      `${groups === 1 ? 'group' : 'groups'} (${shown.join('; ')})`
    )
  }

  // The solved lens of the first camera group, for the log: "k1 −0.0812, k2 0.0119, …".
  function lensLine(lenses) {
    const lens = Object.values(lenses ?? {}).find(Boolean)
    if (!lens) return 'lens unchanged'
    const terms = lens.fisheye
      ? ['k1', 'k2', 'k3', 'k4']
      : ['k1', 'k2', 'k3', 'p1', 'p2', ...(lens.b1 || lens.b2 ? ['b1', 'b2'] : [])]
    return `lens ${terms.map((k) => `${k} ${(lens[k] ?? 0).toPrecision(4)}`).join(', ')}`
  }

  // Images' sensor ids as small integers (BA groups shared intrinsics by them).
  // A multispectral rig for a re-solve (rigModel.js): each band photo's capture and its
  // lens offset as the model's cameras have it now, keyed by uuid (plain data).
  function rigForCameras(cameras) {
    const rig = createRigModel(imagesStore.images.map((im) => ({ uuid: im.uuid, meta: im.meta })))
    if (!rig) return null
    rig.update(cameras)
    const captureOf = {},
      offsets = {}
    for (const uuid of cameras.keys()) {
      const c = rig.captureOf(uuid)
      if (c < 0) continue
      captureOf[uuid] = c
      const o = rig.offsetOf(uuid)
      if (o) offsets[uuid] = { R: o.R.map((r) => [...r]), t: [...o.t] }
    }
    return Object.keys(captureOf).length ? { captureOf, offsets } : null
  }

  // Sensors table ▸ Fixed: per photo, the terms Optimize cameras holds (selfCalHolds.js).
  function holdByUuid() {
    const bySensor = new Map((sensors?.value ?? []).map((s) => [s.id, s]))
    const out = {}
    for (const img of imagesStore.images) {
      const fixed = bySensor.get(img.sensorId)?.fixed
      const bits = fixed ? fixedHoldBits(Object.keys(fixed).filter((k) => fixed[k])) : 0
      if (bits) out[img.uuid] = bits
    }
    return out
  }

  function sensorIndexByUuid() {
    const ids = new Map()
    const out = {}
    for (const img of imagesStore.images) {
      if (img.sensorId == null) continue
      if (!ids.has(img.sensorId)) ids.set(img.sensorId, ids.size)
      out[img.uuid] = ids.get(img.sensorId)
    }
    return out
  }

  // Crop of a streamed cloud (core/lod/streamed.js): the points inside the box come
  // out of its octree as a new, resident cloud that every tool can use. Past the
  // budget the copy is thinned evenly (finer octree levels left out), never cut.
  async function cropStreamed(source, settings, name, onProgress) {
    const statusBefore = reconStatus.value
    reconStatus.value = 'running'
    try {
      const box = { min: settings.min ?? [], max: settings.max ?? [] }
      const projectId = projects.currentProjectId
      const { cloud: flat, plan } = await extractCloudPoints(
        source,
        { box, maxPoints: STREAMED_CROP_MAX_POINTS },
        onProgress,
      )
      // A project closed or switched while the octree was read: the crop is not its.
      if (projects.currentProjectId !== projectId) {
        log('Crop: not added — its project was closed while the points were read', 'warn', 'Products')
        if (reconStatus.value === 'running') reconStatus.value = statusBefore
        return null
      }
      if (!flat.count) {
        log('Crop: no point of the cloud lies inside the box', 'warn', 'Products')
        reconStatus.value = 'done'
        return null
      }
      const cloud = addDerivedCloud(flat, {
        name: name || `${source.name} (cropped)`,
        imported: !!source.imported,
        from: [source],
      })
      if (source.style) cloud.style = copyStyle(source.style)
      source.visible = false
      if (!plan.complete)
        log(
          `Crop: thinned to ${plan.spacing.toPrecision(3)}-unit spacing to stay within ` +
            `${(STREAMED_CROP_MAX_POINTS / 1e6).toFixed(0)} M points; crop a smaller box for full detail`,
          'warn',
          'Products',
        )
      log(
        `Crop: copied ${flat.count.toLocaleString('en')} points of the streamed cloud into "${cloud.name}"`,
        'success',
        'Products',
      )
      reconStatus.value = 'done'
      await save()
      return cloud
    } catch (err) {
      if (editCancelled(err, 'Crop')) return null
      log(`Crop failed: ${err?.message ?? err}`, 'error', 'Products')
      reconStatus.value = 'error'
      return null
    }
  }

  // The points of a streamed reference within the source's box, grown by the search
  // radius (or 10 % of the box), as a plain resident cloud { kind: 'dense', count, pos,
  // col } for one alignment or distance run. Not added to the project.
  async function streamedReference(reference, source, settings, onProgress) {
    const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    for (let i = 0; i < source.count; i++)
      for (let k = 0; k < 3; k++) {
        const v = source.pos[3 * i + k]
        if (v < b.min[k]) b.min[k] = v
        if (v > b.max[k]) b.max[k] = v
      }
    const size = Math.max(...[0, 1, 2].map((k) => b.max[k] - b.min[k]))
    const grow = settings.maxDistance > 0 ? settings.maxDistance : 0.1 * size
    const box = { min: b.min.map((v) => v - grow), max: b.max.map((v) => v + grow) }
    try {
      const { cloud: flat, plan } = await extractCloudPoints(
        reference,
        { box, maxPoints: STREAMED_REFERENCE_MAX_POINTS },
        onProgress,
      )
      if (!flat.count) {
        log(`Cloud edit: the reference "${reference.name}" has no point where the source is`, 'warn', 'Products')
        return null
      }
      log(
        `Cloud edit: read ${flat.count.toLocaleString('en')} points of the streamed reference "${reference.name}" around the source` +
          (plan.complete ? '' : ` (thinned to ${plan.spacing.toPrecision(3)}-unit spacing)`),
        plan.complete ? 'info' : 'warn',
        'Products',
      )
      return { ...flat, id: reference.id, name: reference.name, kind: 'dense' }
    } catch (err) {
      if (editCancelled(err, 'Cloud edit', { status: null })) return null
      log(`Cloud edit failed: ${err?.message ?? err}`, 'error', 'Products')
      return null
    }
  }

  // One slab-split run over the pool (core/products/cloudSlabs.js): `mode` runs on every
  // slab + margin in its own worker; `take(part, result)` keeps each slab's own points'
  // results. Progress is the slabs' mean.
  async function runOverSlabs(cloud, { mode, settings, halo, withNormals = false }, take, onProgress) {
    const workers = Math.max(2, Math.min(POOL_SIZE, Math.ceil(cloud.count / SPLIT_POINTS_PER_WORKER)))
    const { parts } = planCloudSlabs(cloud.pos, cloud.count, { slabs: workers, halo })
    const fractions = new Array(parts.length).fill(0)
    await Promise.all(
      parts.map(async (part, w) => {
        const slab = gatherPoints(cloud, part.idx, { withNormals })
        const transfer = [slab.pos.buffer, ...(slab.nrm ? [slab.nrm.buffer] : [])]
        const { cloud: out, error } = await workerEditCloud(
          { mode, clouds: [{ id: `part-${w}`, kind: 'dense', ...slab }], settings },
          {
            worker: w,
            transfer,
            onLog: (m, l, c) => log(m, l, c ?? 'Products'),
            onProgress: (d, t, lbl, f) => {
              fractions[w] = f ?? d / Math.max(1, t)
              onProgress?.(
                fractions.reduce((a, b) => a + b, 0),
                parts.length,
                lbl,
                fractions.reduce((a, b) => a + b, 0) / parts.length,
              )
            },
          },
        )
        if (error) throw new Error(error)
        take(part, out)
      }),
    )
    return parts.length
  }

  // The dense cloud's buffers as the cloud-edit worker takes them (copies, transferred).
  function editPayload(c, transfer) {
    const pos = c.pos.slice(),
      col = c.col?.slice() || null,
      nrm = c.nrm?.slice() || null
    transfer.push(pos.buffer, ...(col ? [col.buffer] : []), ...(nrm ? [nrm.buffer] : []))
    const attributes = Object.fromEntries(
      Object.entries(c.attributes || {}).map(([key, values]) => {
        const copy = values.slice()
        transfer.push(copy.buffer)
        return [key, copy]
      }),
    )
    return { id: c.id, kind: 'dense', count: c.count, pos, col, nrm, attributes }
  }

  // The outlier filter (Filter with `sor` last) and Estimate normals of a large resident
  // cloud, split over the pool. The outlier filter is exact: a slab's margin is the
  // filter's own neighbour reach (nothing farther counts), and the limit is the whole
  // cloud's mean + ratio·σ. Normals take a margin of six point spacings. → the new cloud,
  // or undefined when the run is not one to split.
  async function splitEdit(source, mode, settings, name, onProgress) {
    const methods = settings.methods ?? []
    const sorLast = mode === 'filter' && methods[methods.length - 1] === 'sor'
    // `split: false` keeps one worker (the bench compares the two).
    if (settings.split === false) return undefined
    if (!(sorLast || mode === 'normals') || POOL_SIZE < 2 || source.count < SPLIT_MIN_POINTS) return undefined
    const t0 = performance.now()
    let result
    if (mode === 'normals') {
      const nrm = new Float32Array(source.count * 3)
      const halo = 6 * (estimateSpacing(cloudBounds(source), source.count) || 1)
      const used = await runOverSlabs(
        source,
        { mode: 'part-normals', settings, halo, withNormals: settings.orient?.kind === 'existing' },
        (part, out) => {
          for (let j = 0; j < part.own; j++) {
            const i = part.idx[j] * 3
            nrm[i] = out.nrm[j * 3]
            nrm[i + 1] = out.nrm[j * 3 + 1]
            nrm[i + 2] = out.nrm[j * 3 + 2]
          }
        },
        onProgress,
      )
      const t = []
      const copy = editPayload(source, t)
      result = { count: source.count, pos: copy.pos, col: copy.col, nrm, attributes: copy.attributes }
      log(
        `Normals: ${source.count.toLocaleString('en')} points on ${pluralize(used, 'worker')} in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
        'info',
        'Products',
      )
    } else {
      // The filters before the outlier filter (cheap, linear) on one worker, then the
      // outlier filter's neighbour means over the pool, then the cut.
      let cloud = source
      const before = methods.slice(0, -1)
      if (before.length) {
        const transfer = []
        const { cloud: pre, error } = await workerEditCloud(
          { mode: 'filter', clouds: [editPayload(source, transfer)], settings: { ...settings, methods: before } },
          { transfer, onLog: (m, l, c) => log(m, l, c ?? 'Products') },
        )
        if (error) throw new Error(error)
        cloud = pre
      }
      if (!cloud?.count) return null
      const sor = settings.sor ?? {}
      const reach = sor.reach > 0 ? sor.reach : 4 * estimateSpacing(cloudBounds(cloud), cloud.count)
      const mean = new Float64Array(cloud.count),
        lonely = new Uint8Array(cloud.count)
      // The slabs' share of the bar: the filters before them and the cut after them
      // (one worker each, no count) take the rest, so the bar does not stand full.
      const used = await runOverSlabs(
        cloud,
        { mode: 'part-sor', settings: { k: sor.k ?? 12, reach }, halo: reach },
        (part, out) => {
          for (let j = 0; j < part.own; j++) {
            mean[part.idx[j]] = out.attributes.mean[j]
            lonely[part.idx[j]] = out.attributes.lonely[j]
          }
        },
        progressShare(onProgress, before.length ? 0.1 : 0, before.length ? 0.8 : 0.9),
      )
      let cnt = 0,
        s1 = 0,
        s2 = 0
      for (let i = 0; i < cloud.count; i++) {
        if (lonely[i]) continue
        cnt++
        s1 += mean[i]
        s2 += mean[i] * mean[i]
      }
      const mu = cnt ? s1 / cnt : 0
      const sigma = cnt ? Math.sqrt(Math.max(s2 / cnt - mu * mu, 0)) : 0
      const limit = mu + (sor.stdRatio ?? 1.5) * sigma
      const keep = new Uint8Array(cloud.count)
      let kept = 0
      for (let i = 0; i < cloud.count; i++)
        if (!lonely[i] && mean[i] <= limit) {
          keep[i] = 1
          kept++
        }
      log(
        `Filter (outlier): mean neighbour distance ${mu.toFixed(4)} ±${sigma.toFixed(4)}, limit ${limit.toFixed(4)} → ` +
          `kept ${kept.toLocaleString('en')} of ${cloud.count.toLocaleString('en')}, on ${pluralize(used, 'worker')} ` +
          `in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
        'info',
        'Products',
      )
      const transfer = [keep.buffer]
      const { cloud: out, error } = await workerEditCloud(
        { mode: 'mask', clouds: [editPayload(cloud, transfer)], settings: { mask: keep, keepSelected: true } },
        { transfer, onLog: () => {} },
      )
      if (error) throw new Error(error)
      result = out
    }
    if (!result?.count) return null
    const cloud = addDerivedCloud(result, {
      name: name || resultName(mode, source, settings),
      imported: !!source.imported,
      from: [source],
    })
    if (KEEPS_SOURCE_STYLE.has(mode) && source.style) cloud.style = copyStyle(source.style)
    if (REPLACES_SOURCE_VIEW.has(mode)) source.visible = false
    log(`Cloud edit: added "${cloud.name}" — ${cloud.count.toLocaleString('en')} points`, 'success', 'Products')
    return cloud
  }

  // Classify Points of a large resident cloud, over the pool (classifyRun.js). → the new
  // cloud, or undefined where one worker does it. The source and its classes stay as they
  // are until the whole result is there.
  async function splitClassify(source, settings, name, style, onProgress) {
    const flat = await classifyOnPool(source, settings, { log, onProgress })
    if (!flat) return undefined
    const cloud = addDerivedCloud(flat, {
      name: name || resultName('classify-ground', source, settings),
      imported: !!source.imported,
      from: [source],
    })
    if (style) cloud.style = style
    cloud.classifiedBy = classifiedBy(settings)
    source.visible = false
    log(`Cloud edit: added "${cloud.name}" — ${cloud.count.toLocaleString('en')} points`, 'success', 'Products')
    return cloud
  }

  // Decimate of a large untextured mesh over the pool (core/products/meshBlocks.js): the
  // blocks decimated apart with their shared vertices locked, to BLOCK_HEADROOM above
  // the target, then one pass over the joined mesh to the target, across the seams.
  // → the decimated flat mesh (null when empty), or undefined where one worker does it
  // (`settings.split === false`, a small or textured mesh, one worker).
  async function decimateOnPool(source, settings, onProgress) {
    if (settings.split === false || POOL_SIZE < 2 || source.uv || source.count < DECIMATE_SPLIT_MIN_TRIANGLES)
      return undefined
    const t0 = performance.now()
    const target =
      settings.targetTriangles != null
        ? Math.max(0, Math.floor(settings.targetTriangles))
        : Math.round(source.count * Math.min(1, Math.max(0, Number(settings.targetRatio) || 0)))
    const { targetTriangles: _t, targetRatio: _r, split: _s, ...opts } = settings
    const workers = Math.max(2, Math.min(POOL_SIZE, Math.floor(source.count / SPLIT_TRIANGLES_PER_WORKER)))
    const { parts, shared } = planMeshBlocks(source, workers)
    const ratio = Math.min(1, (target / Math.max(1, source.count)) * (1 + BLOCK_HEADROOM))
    const fractions = new Array(parts.length).fill(0)
    const blocks = await Promise.all(
      parts.map(async (part, w) => {
        const b = blockMesh(source, part.tris, shared)
        const transfer = [b.mesh.pos.buffer, b.mesh.idx.buffer, ...(b.mesh.col ? [b.mesh.col.buffer] : [])]
        const {
          cloud: out,
          error,
          extra,
        } = await workerEditCloud(
          {
            mode: 'part-decimate',
            clouds: [{ id: `block-${w}`, kind: 'mesh', ...b.mesh }],
            settings: {
              ...opts,
              targetTriangles: Math.round(part.tris.length * ratio),
              locked: b.locked,
              vertex: b.vertex,
            },
          },
          {
            worker: w,
            transfer,
            onLog: (m, l, c) => log(m, l, c ?? 'Products'),
            onProgress: (d, t, lbl, f) => {
              fractions[w] = f ?? d / Math.max(1, t)
              const sum = fractions.reduce((a, c) => a + c, 0)
              onProgress?.(sum, parts.length + 1, msg('progress.label.decimatingBlocks'), sum / (parts.length + 1))
            },
          },
        )
        if (error) throw new Error(error)
        return { mesh: out, vertex: extra.vertex }
      }),
    )
    const joined = joinBlocks(blocks, shared)
    const transfer = [joined.pos.buffer, joined.idx.buffer, ...(joined.col ? [joined.col.buffer] : [])]
    const {
      cloud: out,
      error,
      extra: stats,
    } = await workerEditCloud(
      {
        mode: 'part-decimate',
        clouds: [{ id: 'joined', kind: 'mesh', ...joined }],
        settings: { ...opts, targetTriangles: target },
      },
      {
        transfer,
        onLog: (m, l, c) => log(m, l, c ?? 'Products'),
        onProgress: (d, t, lbl, f) =>
          onProgress?.(
            parts.length + (f ?? 0),
            parts.length + 1,
            msg('progress.label.decimatingSeams'),
            (parts.length + (f ?? 0)) / (parts.length + 1),
          ),
      },
    )
    if (error) throw new Error(error)
    if (!out?.count) return null
    log(
      `Decimate: ${out.count.toLocaleString('en')} triangles from ${source.count.toLocaleString('en')}, ` +
        `${pluralize(parts.length, 'block')} on ${pluralize(parts.length, 'worker')} ` +
        `(${joined.count.toLocaleString('en')} joined, then across the seams), largest error ` +
        `${(stats?.maxError ?? 0).toPrecision(3)}, in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
      'Products',
    )
    return out
  }

  // The Decimate tool on a large untextured mesh: decimateOnPool, its result added to the
  // project. → the new mesh, null when empty, undefined where one worker does it.
  async function splitDecimate(source, settings, name, onProgress) {
    const out = await decimateOnPool(source, settings, onProgress)
    if (!out) return out
    const mesh = addDerivedMesh(out, {
      name: name || resultName('mesh-decimate', source),
      imported: !!source.imported,
      from: [source],
    })
    if (source.style) mesh.style = copyStyle(source.style)
    if (REPLACES_SOURCE_VIEW.has('mesh-decimate')) source.visible = false
    log(`Cloud edit: added "${mesh.name}" — ${mesh.count.toLocaleString('en')} triangles`, 'success', 'Products')
    return mesh
  }

  // A mesh decimated to `targetTriangles` without adding it to the project (Export Mesh
  // ▸ Triangles): over the pool where the Decimate tool would split it, else on one
  // worker. A textured mesh's copies are joined and the surface decimated untextured
  // (core/products/meshDecimate.js), so the result has no texture.
  // → { nVerts, count, pos, idx, col } or null when empty.
  async function decimatedMesh(source, targetTriangles, onProgress) {
    const settings = { targetTriangles, preserveBoundary: DECIMATE_MESH_DEFAULTS.preserveBoundary }
    const pooled = await decimateOnPool(source, settings, onProgress)
    if (pooled !== undefined) return pooled
    const t0 = performance.now()
    const raw = toRaw(source)
    const m = {
      id: 'export',
      kind: 'mesh',
      nVerts: raw.nVerts,
      count: raw.count,
      pos: raw.pos.slice(0, raw.nVerts * 3),
      idx: raw.idx.slice(0, raw.count * 3),
      ...(raw.col ? { col: raw.col.slice(0, raw.nVerts * 3) } : {}),
      ...(raw.uv ? { uv: raw.uv.slice() } : {}),
    }
    const transfer = [m.pos.buffer, m.idx.buffer, ...(m.col ? [m.col.buffer] : []), ...(m.uv ? [m.uv.buffer] : [])]
    const {
      cloud: out,
      error,
      extra: stats,
    } = await workerEditCloud(
      { mode: 'part-decimate', clouds: [m], settings },
      {
        transfer,
        onLog: (msg, l, c) => log(msg, l, c ?? 'Products'),
        onProgress: (d, t, lbl, f) => onProgress?.(d, t, msg('progress.label.decimating'), f),
      },
    )
    if (error) throw new Error(error)
    if (!out?.count) return null
    log(
      `Decimate: ${out.count.toLocaleString('en')} triangles from ${raw.count.toLocaleString('en')} on one ` +
        `worker, largest error ${(stats?.maxError ?? 0).toPrecision(3)}, in ` +
        `${((performance.now() - t0) / 1000).toFixed(1)}s`,
      'info',
      'Products',
    )
    return out
  }

  async function editClouds(request, onProgress) {
    cloudEditsRunning.value++
    try {
      return await editCloudsNow(request, onProgress)
    } finally {
      cloudEditsRunning.value--
    }
  }
  async function editCloudsNow({ mode, sourceIds = [], settings = {}, name, style = null } = {}, onProgress) {
    // Model edits (Tools ▸ Model ▾): one shared commit path, refineMainSparse.
    // Sparse Model's last step for a model merged from pieces (sparseRun.js).
    if (mode === 'anchor') {
      return refineMainSparse({
        label: 'Merged pieces held to the control',
        sourceId: sourceIds[0],
        createdAt: settings.createdAt,
        keepSummary: true,
        run: (packed, survey) => workerAnchorSparse(packed, survey),
        describe: () => 'every camera, the merged ones too, held to the GCPs and camera positions in one solve',
      })
    }
    if (mode === 'sparse') {
      return refineMainSparse({
        label: 'Gradual selection',
        sourceId: sourceIds[0],
        createdAt: settings.createdAt,
        onProgress,
        run: (packed, survey) =>
          workerRefineSparse(packed, { metric: settings.metric, threshold: settings.threshold }, survey),
        describe: (r) => `removed ${r.removed} points`,
      })
    }
    if (mode === 'optimize') {
      const best = settings.refine === 'best'
      const full = settings.refine === 'full' || best
      let lensOfUuid
      try {
        lensOfUuid = modelLensByUuid({ rational: !full })
      } catch (err) {
        log(`Optimize cameras stopped: ${err.message}`, 'error', 'Sparse')
        return null
      }
      const what = best
        ? 'focal length, principal point and the lens model with the lowest BIC'
        : full
          ? 'focal length, principal point and lens'
          : settings.refine === 'f,cxcy'
            ? 'focal length and principal point'
            : 'focal length'
      return refineMainSparse({
        label: 'Optimize cameras',
        sourceId: sourceIds[0],
        createdAt: settings.createdAt,
        onProgress,
        // Every camera solves in recorded pixels with its lens (held, or for the full
        // lens solved), and its observations are re-derived about the new K and lens
        // (gradualSelection.js).
        run: async (packed, survey) => {
          const out = await workerOptimizeSparse(
            packed,
            { refine: settings.refine, sensorOfUuid: sensorIndexByUuid(), lensOfUuid, holdOfUuid: holdByUuid() },
            survey,
          )
          const choice = out?.lensChoice
          if (choice) log(lensChoiceLine(choice), 'info', 'Sparse')
          return out
        },
        describe: (r) =>
          `refined the ${what} (largest focal change ${((r.focalChange ?? 0) * 100).toFixed(2)}%)` +
          (full ? `; ${lensLine(r.lenses)}` : '') +
          (r.removed ? `, dropped ${r.removed} points with fewer than two observations` : ''),
        // The solved lens becomes the model's: dense, the GCP marks and the views use it.
        calibrationOf: full ? (r) => calibrationWithLenses(r.lenses) : null,
      })
    }
    // Which kinds each slot accepts. Mesh ▾ tools read a mesh; the reference of an
    // alignment or a distance may be a dense cloud or a mesh; everything else is
    // dense-only (a sparse cloud's points carry view-tracks — never edited here).
    const meshSource = MESH_EDIT_MODES.has(mode)
    let resolved = sourceIds.map((id) => clouds.value.find((c) => c.id === id) ?? null)
    // A streamed source of an alignment: found on a sample of it, then applied to all of
    // it by the streamed Transform (below, once the worker has the transform).
    const streamedSource = mode === 'icp' && isStreamed(resolved[0]) && editStreamedCloud ? resolved[0] : null
    // A streamed source or reference is read before the worker runs, and a streamed
    // source moved after it: each part counts from 0 and the bar never goes back, so
    // each fills its own share (READ_SHARE a read, the move the same as the alignment).
    let barAt = 0
    const barPart = (share) => {
      const part = progressShare(onProgress, barAt, share)
      barAt += share
      return part
    }
    if (streamedSource) {
      if (!extractCloudPoints || !resolved[1] || resolved[1].id === streamedSource.id) {
        log('Cloud edit: choose a reference other than the source', 'warn', 'Products')
        return null
      }
      try {
        const { cloud: flat, plan } = await extractCloudPoints(
          streamedSource,
          { maxPoints: STREAMED_ICP_SAMPLE_POINTS },
          barPart(READ_SHARE),
        )
        if (!flat.count) return null
        log(
          `ICP: aligning on ${flat.count.toLocaleString('en')} points of the streamed source "${streamedSource.name}"` +
            (plan.complete ? '' : ` (${plan.spacing.toPrecision(3)}-unit spacing)`) +
            `, then moving all ${streamedSource.count.toLocaleString('en')}`,
          'info',
          'Products',
        )
        resolved = [
          { ...flat, id: `${streamedSource.id}:sample`, name: streamedSource.name, kind: 'dense' },
          resolved[1],
        ]
        // The automatic search radius is the whole cloud's (10× its spacing), not the
        // thinned sample's.
        if (!(settings.maxDistance > 0))
          settings = {
            ...settings,
            maxDistance: 10 * (estimateSpacing(anyCloudBounds(streamedSource), streamedSource.count) || 1),
          }
      } catch (err) {
        if (editCancelled(err, 'Cloud edit', { status: null })) return null
        log(`Cloud edit failed: ${err?.message ?? err}`, 'error', 'Products')
        return null
      }
    }
    // A streamed reference (an imported survey too large to hold): only the part around
    // the source matters, read from its octree as a resident cloud for this run.
    if (REFERENCE_MODES.has(mode) && isStreamed(resolved[1]) && resolved[0]?.pos && extractCloudPoints) {
      const ref = await streamedReference(resolved[1], resolved[0], settings, barPart(READ_SHARE))
      if (!ref) return null
      resolved = [resolved[0], ref]
    }
    const okKind = (c, slot) =>
      c &&
      c.count > 0 &&
      !isStreamed(c) &&
      (slot === 0
        ? meshSource
          ? c.kind === 'mesh'
          : c.kind === 'dense'
        : REFERENCE_MODES.has(mode)
          ? c.kind === 'dense' || c.kind === 'mesh'
          : c.kind === 'dense')
    const sources = resolved.filter((c, slot) => okKind(c, slot))
    const streamed = resolved.find(isStreamed)
    if (streamed && mode === 'crop' && !settings.invert && resolved.length === 1 && extractCloudPoints) {
      return cropStreamed(streamed, settings, name, onProgress)
    }
    // The edits that run on a streamed cloud itself, into a new streamed cloud.
    if (streamed && resolved.length === 1 && STREAMED_EDIT_MODES.has(mode) && editStreamedCloud) {
      if ((mode === 'mask' || mode === 'classify') && !settings.selection) {
        log('Selection edit: the selection no longer matches the cloud — select again', 'warn', 'Products')
        return null
      }
      reconStatus.value = 'running'
      try {
        const label = {
          'crop': 'cropped',
          'mask': 'edited',
          'classify': 'reclassified',
          'filter': 'filtered',
          'classify-ground':
            settings.aboveGround?.vegetation || settings.aboveGround?.buildings ? 'classified' : 'ground',
          'transform': 'transformed',
        }[mode]
        const selection = mode === 'mask' || mode === 'classify'
        // A selection edit of a derived cloud refines it (as for a resident cloud): the
        // new one takes its place, and the old octree's files are pruned once no cloud
        // names them (the next octree build, or the project's next open).
        const refine = selection && streamed.derived
        const cloud = await editStreamedCloud(
          streamed,
          {
            mode,
            settings,
            name: refine
              ? streamed.name
              : name || (selection ? `${streamed.name} (${label})` : resultName(mode, streamed, settings)),
          },
          onProgress,
        )
        if (cloud && mode === 'classify-ground') {
          cloud.style = { field: 'attribute:classification' }
          cloud.classifiedBy = classifiedBy(settings)
        }
        const undoLabel = editLabel(mode, settings.keepSelected)
        if (cloud && refine) {
          clouds.value = clouds.value.filter((c) => c !== streamed)
          history.record({
            kind: 'swap',
            cloudId: cloud.id,
            cloud: streamed,
            label: undoLabel,
            bytes: 0,
            streamed: true,
          })
          syncHistory()
        } else if (cloud && (selection || REPLACES_SOURCE_VIEW.has(mode))) {
          streamed.visible = false
          if (selection) {
            history.record({
              kind: 'fork',
              cloudId: cloud.id,
              sourceId: streamed.id,
              label: undoLabel,
              bytes: 0,
              streamed: true,
            })
            syncHistory()
          }
        }
        // editStreamedCloud saved the new cloud as it added it; what is set on it and on
        // its source since (the classes' colouring, the source hidden) is saved here.
        if (cloud) await save()
        reconStatus.value = cloud ? 'done' : 'error'
        if (cloud)
          log(
            `Cloud edit: added "${cloud.name}" (${cloud.count.toLocaleString('en')} points, streamed)`,
            'success',
            'Products',
          )
        return cloud
      } catch (err) {
        if (editCancelled(err, 'Cloud edit')) return null
        log(`Cloud edit failed: ${err?.message ?? err}`, 'error', 'Products')
        reconStatus.value = 'error'
        return null
      }
    }
    if (streamed) {
      log(streamedRefusal(streamed, 'Cloud edit'), 'warn', 'Products')
      return null
    }
    if (!sources.length || sources.length !== resolved.length) {
      log(`Cloud edit: no usable ${meshSource ? 'mesh' : 'dense cloud'} for this tool`, 'warn', 'Products')
      return null
    }
    if (sources.length === 1 && SPLIT_EDIT_MODES.has(mode)) {
      reconStatus.value = 'running'
      try {
        const cloud =
          mode === 'mesh-decimate'
            ? await splitDecimate(sources[0], settings, name, onProgress)
            : mode === 'classify-ground'
              ? await splitClassify(sources[0], settings, name, style, onProgress)
              : await splitEdit(sources[0], mode, settings, name, onProgress)
        if (cloud !== undefined) {
          reconStatus.value = 'done'
          if (cloud) await save()
          else log('Cloud edit: the result is empty — nothing was added', 'warn', 'Products')
          return cloud
        }
      } catch (err) {
        if (editCancelled(err, 'Cloud edit')) return null
        log(`Cloud edit failed: ${err?.message ?? err}`, 'error', 'Products')
        reconStatus.value = 'error'
        return null
      }
    }
    if (mode === 'merge' && sources.length < 2) {
      log('Cloud edit: merge needs at least two dense clouds', 'warn', 'Products')
      return null
    }
    if (REFERENCE_MODES.has(mode) && (sources.length < 2 || sources[0].id === sources[1].id)) {
      log('Cloud edit: choose a reference other than the source', 'warn', 'Products')
      return null
    }
    const transfer = []
    const payload = sources.map((c) => {
      const pos = c.pos.slice()
      const col = c.col?.slice() || null
      const nrm = c.nrm?.slice() || null
      transfer.push(pos.buffer)
      if (col) transfer.push(col.buffer)
      if (nrm) transfer.push(nrm.buffer)
      if (c.kind === 'mesh') {
        const idx = c.idx.slice()
        transfer.push(idx.buffer)
        // A textured mesh: UVs and a page per face travel with it (meshEdit.js carries
        // them); Sample to points also needs the pages themselves, and Clean Mesh to
        // colour the patches it closes.
        const tex =
          c.uv && c.texture
            ? {
                uv: c.uv.slice(),
                page: facePages(c.texture.groups, c.count),
                ...(mode === 'mesh-sample' || mode === 'mesh-clean'
                  ? { texture: { data: c.texture.data, pages: c.texture.pages.map((p) => ({ ...p })) } }
                  : {}),
              }
            : {}
        if (tex.uv) transfer.push(tex.uv.buffer, tex.page.buffer)
        return { id: c.id, kind: 'mesh', count: c.count, nVerts: c.nVerts, pos, col, idx, ...tex }
      }
      const attributes = Object.fromEntries(
        Object.entries(c.attributes || {}).map(([key, values]) => {
          const copy = values.slice()
          transfer.push(copy.buffer)
          return [key, copy]
        }),
      )
      return { id: c.id, kind: 'dense', count: c.count, pos, col, nrm, attributes }
    })
    if (mode === 'mask' || mode === 'classify') {
      // The viewer's selection is stamped with the buffer it was drawn from; a
      // replaced cloud (re-fuse, another edit) must not receive a stale mask.
      if (!(settings.mask instanceof Uint8Array) || settings.mask.length !== sources[0].count) {
        log('Selection edit: the selection no longer matches the cloud — select again', 'warn', 'Products')
        return null
      }
      transfer.push(settings.mask.buffer)
    }
    // The worker's share: all that is left, or with a streamed source to move after it,
    // half of it. Without a read before it, the worker's own fraction is the bar.
    const workerBar = streamedSource
      ? barPart((1 - barAt) / 2)
      : barAt > 0
        ? barPart(1 - barAt)
        : (d, t, lbl, f) => onProgress?.(d, t, lbl, f)
    reconStatus.value = 'running'
    try {
      const {
        cloud: edited,
        error,
        extra,
      } = await workerEditCloud(
        { mode, clouds: payload, settings },
        {
          onLog: (m, l, c) => log(m, l, c ?? 'Products'),
          onProgress: workerBar,
          transfer,
        },
      )
      if (error) throw new Error(error)
      if (!edited?.count) {
        log('Cloud edit: the result is empty — nothing was added', 'warn', 'Products')
        reconStatus.value = 'done'
        return null
      }
      if (streamedSource) {
        const cloud = await editStreamedCloud(
          streamedSource,
          {
            mode: 'transform',
            settings: { transform: extra.transform },
            name: name || resultName('icp', streamedSource),
          },
          barPart(1 - barAt),
        )
        if (cloud) {
          // The aligned copy shows in place of its source, and stays so after a reload.
          streamedSource.visible = false
          await save()
        }
        reconStatus.value = cloud ? 'done' : 'error'
        if (cloud)
          log(
            `Cloud edit: added "${cloud.name}" (${cloud.count.toLocaleString('en')} points, streamed)`,
            'success',
            'Products',
          )
        return cloud
      }
      let cloud
      if ((mode === 'mask' || mode === 'classify') && sources[0].derived) {
        // A derived cloud is already the user's own working copy, so selection
        // edits refine it in place — repeated cleanup must not stack one full copy
        // per stroke in memory and OPFS. Computed and imported clouds stay
        // untouched: their first selection edit forks a derived copy (below).
        const before = clouds.value.find((c) => c.id === sources[0].id)
        cloud = replaceDerivedCloud(sources[0], edited)
        if (cloud && before)
          history.record({
            kind: 'replace',
            cloudId: cloud.id,
            cloud: before,
            label: editLabel(mode, settings.keepSelected),
            bytes: heavyBytes(before),
          })
        if (!cloud) {
          log('Selection edit: the cloud was removed while the edit ran', 'warn', 'Products')
          reconStatus.value = 'done'
          return null
        }
        log(
          mode === 'classify'
            ? `Classify: "${cloud.name}" updated`
            : `Selection edit: "${cloud.name}" now has ${cloud.count.toLocaleString('en')} points`,
          'success',
          'Products',
        )
        // A reclassification shows its classes.
        if (mode === 'classify' && cloud.style?.field !== 'attribute:classification')
          cloud.style = { ...(cloud.style || {}), field: 'attribute:classification' }
      } else {
        const opts = {
          name:
            name ||
            (mode === 'mask' || mode === 'classify'
              ? `${sources[0].name} (${mode === 'mask' ? 'edited' : 'classified'})`
              : resultName(mode, sources[0], settings)),
          // Provenance follows the SOURCE (slot 0) — a reference only informs the edit.
          imported: REFERENCE_MODES.has(mode) ? !!sources[0].imported : sources.every((c) => c.imported),
          from: REFERENCE_MODES.has(mode) ? [sources[0]] : sources,
        }
        cloud = edited.idx
          ? addDerivedMesh(carryTexture(sources[0], edited, mode), opts)
          : addDerivedCloud(edited, opts)
        // A tool may start its result on a colouring (distance → a diverging ramp);
        // a function sees the worker's small result record (e.g. the distance spread).
        const startStyle =
          mode === 'classify'
            ? { field: 'attribute:classification' }
            : typeof style === 'function'
              ? style(extra ?? null)
              : style
        if (startStyle) cloud.style = startStyle
        else if (KEEPS_SOURCE_STYLE.has(mode) && sources[0].style) cloud.style = copyStyle(sources[0].style)
        if (mode === 'classify-ground') cloud.classifiedBy = classifiedBy(settings)
        // A section's slice is a side product: a workflow's tool chain never picks it up.
        if (mode === 'section') cloud.section = true
        // Show the edit in place of its source; the source stays one visibility
        // toggle away for comparison or to start over.
        if (mode === 'merge') for (const c of sources) c.visible = false
        else if (mode === 'mask' || mode === 'classify' || REPLACES_SOURCE_VIEW.has(mode)) sources[0].visible = false
        if (mode === 'mask' || mode === 'classify')
          history.record({
            kind: 'fork',
            cloudId: cloud.id,
            sourceId: sources[0].id,
            label: editLabel(mode, settings.keepSelected),
            bytes: 0,
          })
        log(
          `Cloud edit: added "${cloud.name}" — ${
            cloud.kind === 'mesh'
              ? `${cloud.count.toLocaleString('en')} triangles`
              : `${cloud.count.toLocaleString('en')} points`
          }`,
          'success',
          'Products',
        )
      }
      reconStatus.value = 'done'
      syncHistory()
      await save()
      return cloud
    } catch (err) {
      if (editCancelled(err, 'Cloud edit')) return null
      log(`Cloud edit failed: ${err?.message ?? err}`, 'error', 'Products')
      reconStatus.value = 'error'
      return null
    }
  }

  return {
    decimatedMesh,
    heldLodFiles,
    cloudHistory,
    cloudEditsRunning,
    undoCloudEdit,
    redoCloudEdit,
    addDerivedCloud,
    addDerivedMesh,
    replaceDerivedCloud,
    refineMainSparse,
    sensorIndexByUuid,
    editClouds,
  }
}
