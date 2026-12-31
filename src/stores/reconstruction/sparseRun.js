// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ensureProjection, isGeographic, metresPerCrsUnit, transform } from '../../core/crs.js'
import { WGS84_A, WGS84_F } from '../../core/constants.js'
import { isGroundControl } from '../../core/io/gcp.js'
import { isImageEnabled, disabledUuids } from '../../core/imageEnabled.js'
import { precisionFromGcp } from '../../core/gcpAccuracy.js'
import { surveyFrameFor, gcpToSurveyFrame, normalizeLeverArm, buildCameraPriors } from '../../core/sfm/cameraPriors.js'
import {
  gcpsInPinholeFrame,
  makeFrameModelResolver,
  calibrationSnapshot,
  withFocalSigma,
  withFocalHeight,
} from '../../core/sfm/displayFrame.js'
import { formatBytes, deviceBudget } from '../../core/dense/memBudget.js'
import { SFM_TUNING } from '../../core/tuning.js'
import { applyTuningOverrides } from '../tuningOverrides.js'
import {
  projectSparsePeakBreakdownBytes,
  sparseMemoryDecision,
  planSparseRun,
  WASM_SOLVER_LIMIT_BYTES,
  SPARSE_HEAP_FRACTION,
} from '../../core/sfm/memBudget.js'
import {
  cancelRun,
  commitRun,
  isAbort,
  throwIfCancelled,
  releaseIdleWorkers,
  reconstruct as workerReconstruct,
} from '../../workers/computeClient.js'
import { keypointSetFrom, keypointSetTransfer } from '../../core/sfm/keypointSet.js'
import { useMatchesStore } from '../useMatchesStore.js'
import { packMatchPairs, inNameOrder } from '../../core/sfm/matchCodec.js'
import { createTrackCensus } from '../../core/sfm/trackCensus.js'
import * as opfs from '../../utils/opfs.js'
import { toMatchSpace, rootSiftToU8 } from '../../core/features/siftDescriptors.js'
import { unpackReconstructionResult } from '../../core/sfm/resultCodec.js'
import { focalHeightNote } from '../../core/sfm/focalHeight.js'
import { leftOutPhotos, leftOutSummary, secondaryModelOf, unregisteredReason } from '../../core/eval/imageStats.js'
import { completedMatchGraphHealth } from '../../core/eval/matchGraph.js'
import {
  aerialUpRotation,
  camerasLookUp,
  rotateReconstruction,
  sceneUpFromCameras,
} from '../../core/products/projection.js'
import { pluralize } from '../../core/textFormat.js'
import { SparsePoints } from '../../core/sfm/sparsePoints.js'
import { extensionBlocker, resolveExistingCameras } from '../../core/sfm/extendModel.js'
import { runBasis } from '../../core/sfm/runBasis.js'
import { render } from '../../core/i18n/index.js'
import { packSparseCloud } from '../../core/sfm/resultCodec.js'
import { OPTIMIZE_CAMERAS_DEFAULTS } from '../../core/defaults.user.js'
import { markRaw, toRaw } from 'vue'
import { useExternalStore } from '../useExternalStore.js'
import { useFootprintsStore } from '../useFootprintsStore.js'
import { demLayerTest } from '../../composables/demLayerTest.js'
import { demHoldExtent, buildDemHoldGrid } from '../../core/sfm/demHoldGrid.js'
import { localToGrid, gridToLocal, NON_CONFORMAL_LIMIT } from '../../core/products/localFrame.js'
import { datumLabel, isConvertible, heightShifter, shiftRange } from '../../core/verticalDatum.js'

// The sparse reconstruction run, split out of useReconstructionStore: packing the
// keypoints, matches and survey constraints for the SfM worker, the memory
// preflight (and the in-memory release of a replaceable model when headroom is
// short), and committing the solved model — which retires everything built on the
// previous camera solution.
//
// Deps are the store's own refs and helpers; the store keeps the state.
export function createSparseRun({
  lastModelChange = null,
  SUMMARY_HISTORY_MAX,
  clouds,
  frameModelFor,
  gcpsStore,
  healthDirty,
  images,
  imagesById,
  imagesStore,
  invalidateSparseDependents,
  isPersisting,
  log,
  matchStore,
  save,
  posesStore,
  projects,
  reconStatus,
  releaseReplaceableModelForRerun,
  recoverReleasedModel,
  sensors,
  sparseCameras,
  summary,
  summaryHistory,
  supersedeRestore,
  upsertSparseCloud,
  liveSparse,
  sparseRunning,
  mainSparseCloud,
  editClouds,
  hasSparseProducts,
}) {
  // The external 3D evidence a bundle adjustment is held to — enabled ground
  // control and camera priors — as worker-ready plain data, in ONE Cartesian survey
  // frame for a projected CRS (cameraPriors.js surveyFrameFor: scale factor divided
  // out, curvature restored). Reconstruct and gradual selection share it, so a
  // refinement is constrained exactly like the solve it refines.
  //   marks: 'raw'     — GCP marks as clicked (sfm.js maps them alongside keypoints)
  //          'pinhole' — marks mapped into the cameras' frame (for an existing model)
  async function surveyConstraintInput({ marks = 'raw' } = {}) {
    const crs = projects.currentCrs
    if (crs && crs !== 'local') await ensureProjection(crs).catch(() => {})
    const control = gcpsStore.gcps.filter((g) => isGroundControl(g, { precision: precisionFromGcp }))
    const surveyFrame = surveyFrameFor(
      [
        ...control.map((g) => [g.x, g.y, g.z]),
        ...posesStore.poses.filter((p) => p.enabled !== false).map((p) => [p.x, p.y, p.z]),
      ],
      crs,
    )
    // Not conformal (Web Mercator, an Albers or equal-area CRS): no one scale makes the
    // grid Cartesian, so GCPs and camera positions would pull the model out of shape.
    if (surveyFrame?.anisotropy > NON_CONFORMAL_LIMIT) {
      log(
        `Survey constraints not used: ${crs} is not conformal here (its scale differs by ` +
          `${(surveyFrame.anisotropy * 100).toFixed(surveyFrame.anisotropy < 0.01 ? 3 : 1)} % between directions). ` +
          'GCPs and camera positions hold the model only in a conformal CRS such as UTM (Project Settings)',
        'warn',
        'Sparse',
      )
      return { gcps: [], cameraPriors: [], surveyFrame: null }
    }
    if (surveyFrame) {
      log(
        `Survey constraints: fitted in a local metric frame (grid scale factor k=${surveyFrame.k.toFixed(6)}, ` +
          (surveyFrame.fit
            ? `exact to the ellipsoid within ${((surveyFrame.fit.L * (metresPerCrsUnit(crs) ?? 1)) / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} km of its centre`
            : 'curvature restored') +
          ') — the project CRS is unchanged for display and export',
        'info',
        'Sparse',
      )
    }
    const imgById = imagesById()
    // Anchored BA is a Euclidean 3D constraint. Do not mix longitude/latitude
    // degrees with metre elevations, and never invent z=0 for a 2D control point.
    // Post-hoc products enforce the same boundary.
    const inFrame =
      marks === 'pinhole'
        ? gcpsInPinholeFrame(control, {
            imagesById: imgById,
            sparseCameras: sparseCameras.value,
            frameModel: frameModelFor.value,
          })
        : control
    const gcps = isGeographic(crs)
      ? []
      : inFrame
          .map((g) => gcpToSurveyFrame(g, surveyFrame))
          .map((g) => ({
            role: 'control',
            name: g.name ?? null,
            x: g.x,
            y: g.y,
            z: g.z,
            accuracyX: g.accuracyX,
            accuracyY: g.accuracyY,
            accuracyZ: g.accuracyZ,
            correlationXY: g.correlationXY,
            correlationXZ: g.correlationXZ,
            correlationYZ: g.correlationYZ,
            verticalDatum: g.verticalDatum ?? 'unknown',
            observations: (g.observations || [])
              .map((o) => ({
                uuid: imgById.get(o.imageId)?.uuid,
                px: o.px,
                py: o.py,
                accuracyX: o.accuracyX ?? g.accuracyImgX,
                accuracyY: o.accuracyY ?? g.accuracyImgY,
              }))
              .filter((o) => o.uuid != null),
          }))
    // Surveyed/imported and EXIF-derived camera positions; a geographic project's
    // priors get their own survey-centred metric frame (buildCameraPriors).
    // A sensor's GNSS antenna offset makes its images' priors antenna positions.
    const armBySensor = new Map(sensors.value.map((s) => [s.id, normalizeLeverArm(s.gnssLeverArm)]))
    const leverArmFor = (imageId) => armBySensor.get(imgById.get(imageId)?.sensorId) ?? null
    const poses = await posesInControlDatum(posesStore.poses, control, crs)
    const cameraPriors = buildCameraPriors(poses, images.value, crs, {
      surveyFrame,
      leverArmFor,
      onLeftOut: (n) =>
        log(
          `Camera priors: ${pluralize(n, 'position')} left out, because ${n === 1 ? 'it does' : 'they do'} not ` +
            `convert to a longitude and a latitude within ±90° in ${crs}; check those rows of the pose import`,
          'warn',
          'Poses',
        ),
    })
    if (isGeographic(crs) && cameraPriors.length) {
      log(
        `Camera priors: ${pluralize(cameraPriors.length, 'geographic position')} converted to a ` +
          'survey-centred metric frame for bundle adjustment',
        'info',
        'Poses',
      )
    }
    const withArm = cameraPriors.filter((p) => p.leverArm)
    if (withArm.length) {
      const arms = [...new Set(withArm.map((p) => p.leverArm.map((v) => v.toFixed(3)).join(', ')))]
      log(
        `Camera priors: ${withArm.length}/${cameraPriors.length} are GNSS antenna positions, ` +
          `offset from the camera centre by (${arms.slice(0, 3).join('), (')}) m in camera axes` +
          `${arms.length > 3 ? ', …' : ''}`,
        'info',
        'Poses',
      )
    }
    // The frame the atmospheric refraction reads heights and the vertical from
    // (refraction.js): the survey frame, or the geographic positions' own metric frame.
    const refractionFrame = surveyFrame
      ? { earthRadius: surveyFrame.R, metresPerUnit: metresPerCrsUnit(crs) ?? 1 }
      : isGeographic(crs) && cameraPriors.length
        ? { earthRadius: (2 * WGS84_A + WGS84_A * (1 - WGS84_F)) / 3, metresPerUnit: 1 }
        : null
    return { gcps, cameraPriors, surveyFrame, refractionFrame }
  }

  // The camera positions with their heights in the GCPs' vertical datum, when both sets
  // declare one datum each and both convert (core/verticalDatum.js): the solve held to
  // GCPs then holds the camera heights too (core/sfm/surveyConstraints.js
  // priorHeightRule). Only imported positions carry a datum (a Metashape project); EXIF
  // ones are unknown, and the solve tests their heights instead.
  async function posesInControlDatum(poses, control, crs) {
    const only = (list) => {
      const set = new Set(list.map((d) => d ?? 'unknown'))
      return set.size === 1 ? [...set][0] : null
    }
    const from = only(poses.filter((p) => p.enabled !== false).map((p) => p.verticalDatum))
    const to = only(control.map((g) => g.verticalDatum))
    if (!from || !to || from === to || !isConvertible(from) || !isConvertible(to)) return poses
    if (!crs || crs === 'local' || isGeographic(crs)) return poses
    let shift = null
    try {
      shift = await heightShifter(from, to)
    } catch (err) {
      log(
        `Converting the camera heights to the GCPs' datum failed: ${err?.message ?? err}; ` +
          "Sparse Model moves them onto the GCPs' by the offset it measures between the two",
        'warn',
        'Poses',
      )
      return poses
    }
    const perUnit = metresPerCrsUnit(crs) ?? 1
    let min = Infinity,
      max = -Infinity
    const out = poses.map((p) => {
      if (p.enabled === false || ![p.x, p.y, p.z].every(Number.isFinite)) return p
      const dz = shift(...transform([p.x, p.y], crs, 'EPSG:4326'))
      if (!Number.isFinite(dz)) return p
      min = Math.min(min, dz)
      max = Math.max(max, dz)
      return { ...p, z: p.z + dz / perUnit, verticalDatum: to }
    })
    if (Number.isFinite(min))
      log(
        `Camera positions: heights converted ${datumLabel(from)} → ${datumLabel(to)} ` +
          `(${shiftRange({ min, max })}) to match the GCPs in bundle adjustment`,
        'info',
        'Poses',
      )
    return out
  }

  // F13: the frame a model held to a reference DEM by its camera positions was solved
  // in (bundleSession.js runDemAnchoredBundleAdjust → record.sim, SfM → survey frame),
  // turned with the model when it was oriented Z-up (X' = U·X, so R' = R·Uᵀ). The
  // georeference places the model in it instead of refitting it to the cameras, which
  // would lift a block held onto the DEM back onto the GPS heights.
  // → { sim: { scale, R, t, local }, crs, verticalDatum } or null.
  // `request` (the hold's reference, stable ground and σ) is kept with the frame, so a
  // re-solve of the model (Optimize cameras, Gradual selection) holds it to the DEM again.
  function heldFrameOf(record, survey, upTurn, request = null) {
    const sim = record?.sim
    if (!sim || !survey?.surveyFrame) return null
    const U = upTurn
    const R = U
      ? sim.R.map((row) => [0, 1, 2].map((j) => row[0] * U[j][0] + row[1] * U[j][1] + row[2] * U[j][2]))
      : sim.R
    const datums = new Set(posesStore.poses.filter((p) => p.enabled !== false).map((p) => p.verticalDatum ?? 'unknown'))
    return {
      sim: { scale: sim.scale, R, t: [...sim.t], local: { ...survey.surveyFrame } },
      crs: projects.currentCrs,
      verticalDatum: datums.size === 1 ? [...datums][0] : 'unknown',
      ...(request ? { request: { ...request } } : {}),
    }
  }

  // F13 — Georeference ▸ Hold to a reference DEM: the reference sampled once over the
  // block, in the run's survey frame (surveyConstraintInput) and in the vertical datum
  // of the control that places the model, with what is not stable ground left out
  // (core/sfm/demHoldGrid.js). The worker holds the tie points to it
  // (bundleSession.js runDemAnchoredBundleAdjust).
  //   request = { referenceId, stableSetId, sigma (metres) }
  // → { grid, sigma (survey units), reference } or null (logged).
  async function demHoldInput(request, survey) {
    if (!request?.referenceId) return null
    const fail = (why) => {
      log(`Hold to a reference DEM: ${why}; the model is solved without it`, 'warn', 'Sparse')
      return null
    }
    const crs = projects.currentCrs
    const frame = survey.surveyFrame
    if (!frame) return fail('it needs a projected coordinate system (Project Settings) and GCPs or camera positions')
    if (!(request.sigma > 0)) return fail('its height uncertainty must be above 0 m')
    const external = useExternalStore()
    const meta = external.rasterById(request.referenceId)
    if (!meta || meta.kind !== 'dem') return fail('the reference DEM is no longer in the project')
    // The heights of the control that places the model: the GCPs when three or more
    // qualify (the georeference's rule), else the camera positions.
    const control = gcpsStore.gcps.filter((g) => isGroundControl(g, { precision: precisionFromGcp }))
    const placing = control.length >= 3 ? control : posesStore.poses.filter((p) => p.enabled !== false)
    const datums = new Set(placing.map((p) => p.verticalDatum ?? 'unknown'))
    const datum = datums.size === 1 ? [...datums][0] : 'unknown'
    let sampler
    try {
      sampler = await external.referenceDemSampler(meta.id, crs, { strict: true, datum })
    } catch (err) {
      return fail(err?.message ?? String(err))
    }
    const stable = request.stableSetId ? useFootprintsStore().sets.find((l) => l.id === request.stableSetId) : null
    const include = stable ? await demLayerTest({ crs }, [stable], crs) : null
    const extent = demHoldExtent([...survey.cameraPriors.map((p) => [p.x, p.y]), ...survey.gcps.map((g) => [g.x, g.y])])
    if (!extent) return fail('the project has no GCPs or camera positions to say where the block is')
    const sampleLocal = (x, y) => {
      const g = localToGrid([x, y, 0], frame)
      if (include && !include(g[0], g[1])) return NaN
      const H = sampler.sample(g[0], g[1])
      return H == null ? NaN : gridToLocal([g[0], g[1], H], frame)[2]
    }
    const grid = buildDemHoldGrid(extent, sampleLocal, { maxSide: SFM_TUNING.demHoldGridSide })
    if (grid.valid < 4)
      return fail(`"${meta.name}" has no heights over the block${stable ? ` inside "${stable.name}"` : ''}`)
    const perUnit = metresPerCrsUnit(crs) ?? 1
    const refDatum = meta.verticalDatum || 'unknown'
    const conv = sampler.conversion
    log(
      `Hold to a reference DEM: "${meta.name}" sampled over the block on ${grid.w} × ${grid.h} places ` +
        `${(grid.dx * perUnit).toPrecision(3)} m apart, ${((100 * grid.valid) / (grid.w * grid.h)).toFixed(0)}% ` +
        `with a height${stable ? ` on "${stable.name}"` : ''}; σ ${request.sigma} m` +
        (conv && Number.isFinite(conv.min)
          ? `; heights converted ${datumLabel(conv.from)} → ${datumLabel(conv.to)}`
          : datum !== refDatum
            ? `; heights compared as they are (control ${datumLabel(datum)}, reference ${datumLabel(refDatum)})`
            : ''),
      'info',
      'Sparse',
    )
    delete grid.valid
    // The DEM sets the model's height only when both heights are in one known datum
    // (converted, or the same global datum); otherwise it holds the shape alone, the
    // offset between them an unknown datum shift (bundleSession.js runDemAnchoredBundleAdjust).
    const converted = !!(conv && Number.isFinite(conv.min))
    const absolute = converted || (datum === refDatum && isConvertible(datum))
    return { grid, sigma: request.sigma / perUnit, reference: meta.name, absolute }
  }

  // Run incremental SfM in the compute worker (off the main thread). The heavy
  // orchestration lives in core/sfm/sfm.js; this gathers the plain inputs it needs
  // (keypoints + match graph + settings), streams its log/progress back through
  // the usual hooks, then writes the returned model into reactive state and
  // persists it. (The model now lands all at once at the end rather than building
  // up live in the viewer — a fair trade for never freezing the UI.)
  //
  // `addToModel`: add the images with features the main model lacks to it, instead of
  // building a new one (core/sfm/extendModel.js). `existingCameras` ('auto' | 'fixed' |
  // 'refined', resolveExistingCameras): fixed keeps the model's cameras and stamp, so
  // everything built from them stays current; refined then runs Optimize cameras.
  // "; the GCPs did not hold the block (…)" for the closing line, or ''.
  function refusedControlNote(refused) {
    if (!refused?.length) return ''
    const NAME = { positions: 'camera positions', gcps: 'GCPs', dem: 'reference DEM' }
    const kinds = [...new Set(refused.map((r) => NAME[r.kind] ?? r.kind))]
    const worst = refused.reduce((w, r) => (r.after - r.before > w.after - w.before ? r : w))
    return (
      `; the ${kinds.join(' and ')} did not hold the block: holding to ${kinds.length > 1 ? 'them' : 'it'} would ` +
      `raise the reprojection RMS ${worst.before.toFixed(2)} → ${worst.after.toFixed(2)} px, past the safety bound ` +
      '(a wrong position or GCP, or a weak network; see the Quality Report)'
    )
  }

  async function reconstruct(settings = {}, onProgress) {
    const { addToModel = false, existingCameras = 'auto', demHold: demHoldRequest = null, ...solverSettings } = settings
    // The console's session overrides of SFM_TUNING knobs (stores/tuningOverrides.js).
    settings = applyTuningOverrides('sfm', solverSettings, (msg) => log(msg, 'warn', 'Sparse'))
    const base = addToModel ? mainSparseCloud.value : null
    if (addToModel) {
      const fresh = images.value.filter(
        (img) =>
          img.kpStatus === 'done' && (img.kpCount ?? 0) > 0 && isImageEnabled(img) && !base?.cameras?.has(img.uuid),
      ).length
      const why = extensionBlocker(base, fresh)
      if (why) {
        log(`Add to the model: ${render(why)}`, 'error', 'Sparse')
        return
      }
    }
    const extendMode = base ? resolveExistingCameras(existingCameras, { hasProducts: hasSparseProducts() }) : null
    // The hold to a reference DEM is asked for each run (Georeference ▸ Hold to a
    // reference DEM): a run that replaces or extends a held model without it ends up on
    // the camera positions' heights again.
    // (Existing cameras ▸ Refined runs Optimize cameras afterwards, which holds it again.)
    if (mainSparseCloud.value?.heldFrame && (base ? extendMode !== 'refined' : !demHoldRequest))
      log(
        base
          ? 'Add to the model: the images are added without the hold to the reference DEM the model was solved with; ' +
              'run Georeference ▸ Hold to a reference DEM again afterwards to keep it'
          : 'The model being replaced was held to a reference DEM; this run is not (Georeference ▸ Hold to a ' +
              'reference DEM runs Sparse Model with the hold)',
        'warn',
        'Sparse',
      )
    liveInModelFrame = !!base
    supersedeRestore()
    reconStatus.value = 'running'
    sparseRunning.value = true
    let stopMemoryWatchdog = () => {}
    const runProjectId = projects.currentProjectId

    try {
      // Descriptors are required for matching, never for SfM. In a persistent
      // project they are already in OPFS and can be loaded on demand if matching
      // is run again. Keeping 127 × 25k × 128 float SIFT descriptors resident could
      // consume ~1.5 GiB (a quarter of it since SIFT is stored as bytes) and was enough
      // to kill the renderer during reconstruction.
      let descriptorBytesReleased = 0
      let descriptorImagesReleased = 0
      if (isPersisting()) {
        for (const img of images.value) {
          const bytes = img.descriptors?.byteLength ?? 0
          if (!bytes || imagesStore.hasUnsavedFeatures(img)) continue // the only copy
          descriptorBytesReleased += bytes
          descriptorImagesReleased++
          img.descriptors = null
        }
      }
      if (descriptorBytesReleased) {
        log(
          `Released ${formatBytes(descriptorBytesReleased)} of persisted descriptors from ` +
            `${pluralize(descriptorImagesReleased, 'image')} before reconstruction`,
          'info',
          'Sparse',
        )
        // Yield once so the engine can reclaim detached descriptor backing stores
        // before the live-heap reading below. Never assume it did: the decision
        // uses the observed value without subtracting bytes optimistically.
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      // Counts gate and size the run: keypoints and matches are on disk, read below
      // image by image / pair by pair straight into the worker input.
      // By name, not import order (the file picker's order varies): with inNameOrder below,
      // the same photos and matches always reach the solver in the same order.
      // A disabled image (core/imageEnabled.js) stays out, and so do its pairs.
      const off = images.value.filter((img) => !isImageEnabled(img))
      if (off.length) log(`${pluralize(off.length, 'disabled image')} left out of the reconstruction`, 'info', 'Sparse')
      let imgs = images.value
        .filter((img) => img.kpStatus === 'done' && (img.kpCount ?? 0) > 0 && isImageEnabled(img))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      const sensorById = new Map(sensors.value.map((s) => [s.id, s]))
      const reconstructionTransfers = []
      const offUuids = disabledUuids(off)
      const reconstructionPairs = [...matchStore.value.values()].filter(
        (e) => e.status === 'done' && e.enabled !== false && !offUuids.has(e.idA) && !offUuids.has(e.idB),
      )

      // Renderer OOM cannot be caught after the fact. Refuse before constructing
      // the large plain worker input when its projected peak exceeds safe headroom.
      const keypointCount = imgs.reduce((sum, img) => sum + (img.kpCount ?? 0), 0)
      const matchCount = reconstructionPairs.reduce((sum, pair) => sum + (pair.nMatches ?? 0), 0)
      // Guided track extension ships 128 B of descriptors per keypoint and builds
      // keypoint grids. When it is what pushes a run past a ceiling, the run goes ahead
      // without it (logged, recorded in the summary, flagged by the verdict) rather than
      // being refused or dying in the worker.
      let guided = settings.guidedTrackExtension ?? SFM_TUNING.guidedTrackExtension
      const project = (withGuided, census = null) =>
        projectSparsePeakBreakdownBytes({
          keypointCount,
          matchCount,
          imageCount: imgs.length,
          descriptorBytesPerKeypoint: withGuided ? 128 : 0,
          census,
        })
      const heap = globalThis.performance?.memory
      const hardwareBudget = deviceBudget({
        deviceMemoryGB: Number(globalThis.navigator?.deviceMemory) || null,
        jsHeapLimitBytes: Number(heap?.jsHeapSizeLimit) || null,
      }).budgetBytes
      const decideMemory = (peak) => ({
        renderer: sparseMemoryDecision({
          estimateBytes: peak.rendererHeapBytes,
          bufferBytes: peak.rendererBufferBytes,
          usedHeapBytes: Number(globalThis.performance?.memory?.usedJSHeapSize),
          heapLimitBytes: Number(globalThis.performance?.memory?.jsHeapSizeLimit),
          fallbackBudgetBytes: hardwareBudget,
        }),
        // A Web Worker is a separate V8 isolate with its own heap ceiling. Comparing
        // renderer-used + worker-projected bytes to one isolate's limit rejected safe
        // runs (the 127-image DJI set: 1.40 + 2.35 > 3.52 GB) even though neither heap
        // approached its own ceiling.
        worker: sparseMemoryDecision({
          estimateBytes: peak.workerHeapBytes,
          // The renderer's input buffers are transferred into the worker, so they are
          // part of this, not held twice.
          bufferBytes: peak.workerBufferBytes,
          usedHeapBytes: 0,
          heapLimitBytes: Number(globalThis.performance?.memory?.jsHeapSizeLimit),
          fallbackBudgetBytes: hardwareBudget,
        }),
      })
      const ceiling = (d) => (d.limitBytes ? ` ≤ ${formatBytes(d.limitBytes)} ceiling` : '')
      const refuse = (peak, decisions) => {
        reconStatus.value = 'error'
        const parts = []
        if (!decisions.renderer.heapSafe) parts.push('renderer heap')
        if (!decisions.worker.heapSafe) parts.push('worker heap')
        if (!decisions.renderer.buffersSafe || !decisions.worker.buffersSafe) parts.push('device memory')
        if (peak.wasmSolverSafe === false) parts.push('bundle-adjustment (wasm) memory')
        const where = parts.join(' and ') || 'memory'
        log(
          `Sparse reconstruction stopped before start because the projected ${where} would exceed ` +
            'its safety ceiling. Close other memory-heavy tabs or reduce the image/keypoint/match set' +
            (peak.wasmSolverSafe === false
              ? " (fewer keypoints per image lowers the solver's observation count)"
              : '') +
            '.',
          'error',
          'Sparse',
        )
      }

      // 1. Before anything is read: the renderer has to hold the input it builds (the
      // keypoints and matches; guided extension's descriptors are judged in 2). Its peak
      // does not depend on the tracks. Renderer OOM is not catchable, so this is first.
      let pre = decideMemory(project(false))
      // A reload restores the saved sparse model, so "reload and retry" alone does
      // not create renderer headroom. If the only thing preventing a rerun is the
      // replaceable current result, unload it in memory (the saved copy stays on disk),
      // discard idle worker heaps, yield for collection, and measure again.
      // An extension builds on the loaded model, so it is never released.
      if (!pre.renderer.safe && !base) {
        const released = releaseReplaceableModelForRerun()
        if (released.released) {
          // Idle workers' heaps only: photo ingest or a map preview running beside it
          // keeps its worker (it would refuse while one is busy, which is fine).
          releaseIdleWorkers()
          log(
            `Released the loaded reconstruction before rerun (${released.cameraCount} cameras, ` +
              `${released.pointCount.toLocaleString('en')} points). ` +
              'Nothing is saved until the new model lands; if the run ends without one, the saved model is read back.',
            'info',
            'Sparse',
          )
          await new Promise((resolve) => setTimeout(resolve, 50))
          pre = decideMemory(project(false))
        }
      }
      if (!pre.renderer.safe) {
        log(
          `Sparse memory preflight — ${keypointCount.toLocaleString('en')} keypoints, ` +
            `${matchCount.toLocaleString('en')} matches; renderer heap ` +
            `${pre.renderer.usedBytes != null ? `${formatBytes(pre.renderer.usedBytes)} current + ` : ''}` +
            `${formatBytes(pre.renderer.estimateBytes)}${ceiling(pre.renderer)}, ` +
            `input buffers ${formatBytes(pre.renderer.bufferBytes)}`,
          'error',
          'Sparse',
        )
        refuse({}, { renderer: pre.renderer, worker: { heapSafe: true, buffersSafe: true } })
        return
      }

      const survey = await surveyConstraintInput({ marks: 'raw' })
      const demHold = base ? null : await demHoldInput(demHoldRequest, survey)

      // Keypoints and matches are on disk: read image by image and
      // pair by pair straight into the packed, transferred worker input — never all
      // resident first. Typed arrays (core/sfm/keypointSet.js): ~20 B per keypoint
      // instead of a 104 B object per keypoint per copy.
      const keypointSets = new Map()
      const missingKeypoints = []
      for (const img of imgs) {
        // A Cancel while the files are read stops here, not at the worker job after them.
        throwIfCancelled()
        const kps = await imagesStore.readKeypoints(img)
        if (!kps) {
          missingKeypoints.push(img.name)
          continue
        }
        const set = keypointSetFrom(kps)
        reconstructionTransfers.push(...keypointSetTransfer(set))
        keypointSets.set(img.uuid, set)
      }
      if (missingKeypoints.length) {
        log(
          `Reconstruction: ${pluralize(missingKeypoints.length, 'image')} left out — their keypoints could not be read ` +
            `(${missingKeypoints.slice(0, 5).join(', ')}${missingKeypoints.length > 5 ? ', …' : ''})`,
          'warn',
          'Sparse',
        )
        imgs = imgs.filter((img) => keypointSets.has(img.uuid))
      }
      // Millions of tuple arrays are catastrophic to clone. Each pair's matches are a
      // fresh packed copy (the stream hands views into its read windows), transferred.
      const packedPairMatches = new Map()
      // The census counts what the matches let the solver hold (trackCensus.js).
      const imageIndex = new Map(imgs.map((img, i) => [img.uuid, i]))
      const census = createTrackCensus(imgs.map((img) => keypointSets.get(img.uuid)?.n ?? 0))
      await useMatchesStore().streamPairMatches(reconstructionPairs, (e, m) => {
        const packed = packMatchPairs(m)
        packedPairMatches.set(e, packed)
        const a = imageIndex.get(e.idA),
          b = imageIndex.get(e.idB)
        if (a != null && b != null) census.add(a, b, packed)
      })
      const tracks = census.finish()
      throwIfCancelled()

      // 2. With the tracks counted: the worker, the solver's wasm memory and guided
      // extension's descriptors. When guided extension is what pushes the run past a
      // ceiling, the run goes ahead without it rather than being refused.
      const plan = planSparseRun({ guided, project: (g) => project(g, tracks), decide: decideMemory })
      const { peak, decisions } = plan
      let guidedSkippedForMemory = null
      if (plan.guidedDropped) {
        guided = false
        const w = plan.withGuidedPeak
        const reason =
          `worker heap ${formatBytes(w.workerHeapBytes)} / buffers ` +
          `${formatBytes(w.workerBufferBytes)} projected with it, ` +
          `${formatBytes(peak.workerHeapBytes)} / ${formatBytes(peak.workerBufferBytes)} without`
        guidedSkippedForMemory = { reason, withBytes: w.workerBytes, withoutBytes: peak.workerBytes }
        log(
          `Sparse memory preflight: guided track extension turned off for this run so it fits — ${reason}. ` +
            'The model is complete without it; lower the keypoint cap or the preselection neighbours to keep it.',
          'warn',
          'Sparse',
        )
      }
      log(
        `Sparse memory preflight — ${keypointCount.toLocaleString('en')} keypoints, ` +
          `${matchCount.toLocaleString('en')} matches → ${tracks.observations.toLocaleString('en')} keypoints in ` +
          `${tracks.tracks.toLocaleString('en')} tracks${guided ? ', guided extension on' : ''}; renderer heap ` +
          `${decisions.renderer.usedBytes != null ? `${formatBytes(decisions.renderer.usedBytes)} current + ` : ''}` +
          `${formatBytes(peak.rendererHeapBytes)}${ceiling(decisions.renderer)}, ` +
          `input buffers ${formatBytes(peak.rendererBufferBytes)}; ` +
          `worker projected heap ${formatBytes(peak.workerHeapBytes)}${ceiling(decisions.worker)}, ` +
          `buffers ${formatBytes(peak.workerBufferBytes)}` +
          `${decisions.worker.bufferLimitBytes ? ` ≤ ${formatBytes(decisions.worker.bufferLimitBytes)} device budget` : ''}` +
          ` (of which bundle adjustment ${formatBytes(peak.solverWasmBytes)} for ` +
          `${peak.observations.toLocaleString('en')} observations, ${peak.points.toLocaleString('en')} points ` +
          `≤ ${formatBytes(WASM_SOLVER_LIMIT_BYTES)} wasm memory)`,
        plan.safe ? 'info' : 'error',
        'Sparse',
      )
      if (!plan.safe) {
        refuse(peak, decisions)
        return
      }

      const imageNameByUuid = new Map(imgs.map((img) => [img.uuid, img.name]))
      const input = {
        images: imgs.map((img) => {
          // Forward everything resolveK() may need: the EXIF fields that let it
          // derive focal length in pixels, plus the assigned sensor's intrinsics
          // (which take priority, so edits in the sensor table actually apply).
          const s = img.sensorId ? sensorById.get(img.sensorId) : null
          return {
            uuid: img.uuid,
            name: img.name,
            kpStatus: img.kpStatus,
            // Resolution the keypoints were MEASURED at (keypoint coords themselves
            // are native px). core/scaleContext.js resolves the reprojection gates
            // against it — a gate below the measurement quantum rejects good data.
            // Absent on pre-scale projects ⇒ treated as 1 ⇒ no correction.
            detectScale: img.detectScale ?? null,
            // Sensor id lets BA share one focal across images on the same sensor
            // (self-calibration); null → the image is its own intrinsics group.
            sensorId: img.sensorId ?? null,
            // Read above, one image at a time; transferred rather than cloned.
            keypoints: keypointSets.get(img.uuid),
            // Fiducial detections (F4) — scan-pixel slots the sfm ingest joins with
            // the sensor's calibration to fit this image's scan→canonical transform.
            // Spread to plain objects (the Vue proxy can't be structured-cloned).
            fiducialDetections: (img.fiducialDetections || []).map((d) => ({
              slot: d.slot,
              px: d.px,
              py: d.py,
              family: d.family,
              source: d.source,
              confidence: d.confidence,
              reviewed: d.reviewed,
            })),
            meta: img.meta
              ? {
                  width: img.meta.width,
                  height: img.meta.height,
                  focalLength35: img.meta.focalLength35,
                  focalLength: img.meta.focalLength,
                  focalPlaneXRes: img.meta.focalPlaneXRes,
                  focalPlaneResUnit: img.meta.focalPlaneResUnit,
                  make: img.meta.make,
                  model: img.meta.model,
                  // Sparse Model ▸ Rolling shutter takes the cameras' motion from these.
                  dateTime: img.meta.dateTime,
                  subSecTime: img.meta.subSecTime,
                  // The EXIF orientation the decoder applied: a photo turned by 90° is
                  // read out along its displayed columns (rollingShutter.js readoutAxis).
                  orientation: img.meta.orientation ?? null,
                  // Sparse Model ▸ Camera rig: the band, its capture and its lens offset.
                  band: img.meta.band
                    ? {
                        name: img.meta.band.name,
                        index: img.meta.band.index,
                        captureId: img.meta.band.captureId,
                        wavelength: img.meta.band.wavelength,
                        thermal: img.meta.band.thermal,
                        rigRef: img.meta.band.rigRef,
                        rigRelatives: img.meta.band.rigRelatives,
                        rigTranslations: img.meta.band.rigTranslations,
                      }
                    : null,
                }
              : null,
            sensor: s
              ? {
                  focal: s.focal,
                  focalUnit: s.focalUnit,
                  pixelSize: s.pixelSize,
                  sensorWidthMm: s.sensorWidthMm,
                  cx: s.cx,
                  cy: s.cy,
                  width: s.width,
                  height: s.height,
                  // Lens model (Brown / rational / fisheye) — undistorted at ingest so the
                  // pipeline stays pinhole. Null coeffs are treated as zero.
                  k1: s.k1,
                  k2: s.k2,
                  k3: s.k3,
                  k4: s.k4,
                  k5: s.k5,
                  k6: s.k6,
                  p1: s.p1,
                  p2: s.p2,
                  // The frame's affinity and non-orthogonality (px), part of the lens.
                  b1: s.b1,
                  b2: s.b2,
                  distortionModel: s.distortionModel,
                  // Film-scan interior orientation (F4): kind + fiducial calibration.
                  // The sfm ingest fits a per-image transform and builds one canonical
                  // K per sensor (resolveK path 0).
                  kind: s.kind ?? 'digital',
                  // Stitched half frames (SAT-5): film geometry already corrected.
                  reseauStitched: !!s.reseauStitched,
                  // Panoramic strip segments: exact pinholes of the certificate focal.
                  panoramicSegments: !!s.panoramicSegments,
                  fiducialCalibration: s.fiducialCalibration ? JSON.parse(JSON.stringify(s.fiducialCalibration)) : null,
                  // Sensors table ▸ Fixed: the terms bundle adjustment holds at their value
                  // for this sensor's photos (bundleSession.js holdOfCam).
                  fixed: s.fixed ? Object.keys(s.fixed).filter((k) => s.fixed[k]) : [],
                }
              : null,
          }
        }),
        // Name order, not uuid order (matchCodec.js inNameOrder): the same matches must
        // reconstruct the same model in every session.
        pairs: inNameOrder(
          reconstructionPairs.map((e) => ({
            idA: e.idA,
            idB: e.idB,
            // F (3×3) and matches come from reactive store entries; rebuild them
            // as plain arrays or the Vue proxy can't be structured-cloned to the
            // worker ("[object Array] could not be cloned").
            F: e.F ? e.F.map((row) => [...row]) : null,
            // Streamed above: a fresh packed buffer, transferred into the worker below.
            matches: packedPairMatches.get(e),
            // WS1: weak pairs (valid F below the accept gate) ride through with the flag.
            // sfm.js keeps them out of init / triangulation and feeds
            // them only to PnP correspondence collection (register.js).
            inlierCount: e.inlierCount,
            weak: e.weak ?? false,
            status: 'done',
          })),
          (uuid) => imageNameByUuid.get(uuid),
        ),
        // GCP anchors + camera priors in one survey frame (surveyConstraintInput).
        gcps: survey.gcps,
        cameraPriors: survey.cameraPriors,
        refractionFrame: survey.refractionFrame ?? null,
        // An aerial project's photos look down: the planar seed twin's fallback rule.
        sceneType: projects.currentSceneType ?? null,
        ...(demHold ? { demHold } : {}),
        settings,
        // The model to add to: its points are the live cloud's buffers, so they are
        // cloned into the worker, never transferred. The summary carries its frame.
        ...(base
          ? {
              base: {
                packed: packSparseCloud(base).result,
                // The model's own lens and film frame (the frame its cameras were solved in).
                calibration: base.calibration ? JSON.parse(JSON.stringify(toRaw(base.calibration))) : null,
                summary: JSON.parse(
                  JSON.stringify({
                    selfCalDistortion: toRaw(summary.value)?.selfCalDistortion ?? [],
                    fiducialTransforms: toRaw(summary.value)?.fiducialTransforms ?? [],
                    refraction: toRaw(summary.value)?.refraction ?? [],
                    initPair: toRaw(summary.value)?.initPair ?? null,
                  }),
                ),
              },
            }
          : {}),
      }

      // Each pair's packed matches (a swapped pair's are a new buffer) are transferred.
      for (const p of input.pairs) if (p.matches) reconstructionTransfers.push(p.matches.buffer)
      // Guided track extension needs each image's descriptors in the worker, as
      // COLMAP-style uint8 RootSIFT (×512): 128 B per keypoint instead of 512.
      if (guidedSkippedForMemory) {
        input.settings = { ...settings, guidedTrackExtension: false, guidedSkippedForMemory }
      }
      if (guided) {
        // One image at a time: the float descriptors are 4× the uint8 copy, and loading
        // them all at once (2.2 M keypoints ≈ 1.1 GB) would be the renderer's peak.
        let bytes = 0,
          shipped = 0
        for (let i = 0; i < imgs.length; i++) {
          const img = imgs[i]
          if ((img.detector ?? 'sift') !== 'sift' || (img.descDim ?? 128) !== 128) continue
          // An in-memory copy is newer than the file: its save is under way, or failed.
          const raw =
            img.descriptors ?? (isPersisting() ? await opfs.loadDescriptors(projects.currentProjectId, img.uuid) : null)
          const d = toMatchSpace(raw, img, 128)
          if (!d || d.length !== img.kpCount * 128) continue
          // Stored bytes are this encoding already; the image's own in-memory copy
          // is copied, since the buffer is transferred.
          let u8 = rootSiftToU8(d)
          if (u8 === img.descriptors) u8 = u8.slice()
          input.images[i].descU8 = u8
          reconstructionTransfers.push(u8.buffer)
          bytes += u8.length
          shipped++
        }
        if (shipped) {
          log(
            `Guided track extension: sending ${shipped}/${pluralize(imgs.length, 'image')}' descriptors ` +
              `to the worker (${formatBytes(bytes)}, uint8 RootSIFT)`,
            'info',
            'Sparse',
          )
        }
      }

      // Chrome exposes live heap usage. Poll while the main thread is idle and the
      // worker solves; terminate early because a renderer OOM itself is uncatchable.
      if (Number.isFinite(heap?.usedJSHeapSize) && Number.isFinite(heap?.jsHeapSizeLimit)) {
        const stopAt = heap.jsHeapSizeLimit * SPARSE_HEAP_FRACTION
        let stopped = false
        const timer = setInterval(() => {
          if (stopped || !(performance.memory?.usedJSHeapSize >= stopAt)) return
          stopped = true
          clearInterval(timer)
          const used = performance.memory.usedJSHeapSize
          log(
            `Sparse reconstruction stopped at ${formatBytes(used)} heap usage ` +
              `(safety ceiling ${formatBytes(stopAt)})`,
            'error',
            'Sparse',
          )
          cancelRun('reconstruction stopped before browser memory exhaustion')
        }, 500)
        stopMemoryWatchdog = () => {
          stopped = true
          clearInterval(timer)
        }
      }

      input.liveSnapshots = true
      let packedResult = await workerReconstruct(input, {
        onLog: (message, level, category) => log(message, level, category ?? 'Sparse'),
        onProgress: (done, total, label, fraction, phase) => onProgress?.(done, total, label, fraction, phase),
        onEvent: (ev, [snap]) => {
          if (ev === 'snapshot' && projects.currentProjectId === runProjectId) showLive(snap)
        },
        transfer: reconstructionTransfers,
      })
      // From here the run applies its result (the dependents are invalidated, the model
      // saved): a Cancel now would leave it half applied, so it finishes (computeClient).
      commitRun()
      // The last snapshot stays on screen until the run ends (finally), so the view
      // goes from the live model to the finished one without the earlier clouds between.
      stopMemoryWatchdog()
      stopMemoryWatchdog = () => {}
      const result = unpackReconstructionResult(packedResult)
      // The expanded Maps are now authoritative. Drop the transferred CSR buffers
      // before orientation + persistence allocate their own compact arrays.
      packedResult = null
      log(`Compact result received: ${result.points.length.toLocaleString('en')} points`, 'info', 'Sparse')

      // Apply the compact worker result. The transport codec has already expanded
      // its CSR buffers directly into the Map-based point shape used by the app.
      if (result.status === 'done') {
        let camMap = result.cameras
        let pts = result.points
        // The calibration each new cloud keeps (displayFrame.js calibrationSnapshot): the
        // lens and film frame its cameras were solved in, from the run's own summary. An
        // extension keeps its base's lens for the camera groups the model already had
        // (self-calibration is off for it) with the new images' film frames from the run.
        const imageRef = new Map(
          (images.value ?? []).map((im) => [im.uuid, { uuid: im.uuid, sensorId: im.sensorId ?? null }]),
        )
        const refsOf = (cams) => [...cams.keys()].map((u) => imageRef.get(u) ?? { uuid: u, sensorId: null })
        const runResolver = (runSummary) =>
          makeFrameModelResolver({ summary: runSummary ?? null, sensors: sensors.value })
        const calibrationFor = (cams, runSummary) => {
          const fromRun = runResolver(runSummary)
          if (!base)
            return withFocalHeight(
              withFocalSigma(calibrationSnapshot({ resolve: fromRun, images: refsOf(cams) }), runSummary),
              runSummary,
            )
          const fromBase = makeFrameModelResolver({
            calibration: base.calibration ? toRaw(base.calibration) : null,
            summary: toRaw(summary.value),
            sensors: sensors.value,
          })
          const baseGroups = new Set(
            refsOf(base.cameras).map((r) => (r.sensorId != null ? `s:${r.sensorId}` : `i:${r.uuid}`)),
          )
          const resolve = (im) => {
            if (!baseGroups.has(im.sensorId != null ? `s:${im.sensorId}` : `i:${im.uuid}`)) return fromRun(im)
            const fm = fromBase(im)
            return fm.fiducial ? fm : { ...fm, fiducial: fromRun(im).fiducial }
          }
          return calibrationSnapshot({ resolve, images: refsOf(cams) })
        }

        // Aerial auto-orient: SfM leaves the model in an arbitrary frame (it can
        // come out upside-down). For aerial surveys the cameras look down, so we
        // rotate the whole model Z-up — cameras above the ground — before storing.
        // An extension is in the model's frame already.
        let upTurn = null
        if (!base && projects.currentSceneType === 'aerial') {
          const R = aerialUpRotation(camMap, pts)
          if (R) {
            upTurn = R
            const oriented = rotateReconstruction(camMap, pts, R, { inPlace: true })
            camMap = oriented.cameras
            pts = oriented.points
            // Which camera signal set "up" — an oblique set's viewing directions are
            // not vertical, so say when the level camera plane overrode them.
            const how = sceneUpFromCameras([...camMap.values()], pts)
            log(
              how.source === 'camera-plane'
                ? `Oriented model Z-up from the level camera plane (aerial; the mean viewing direction is ${how.viewTiltDeg.toFixed(1)}° off it — an oblique capture)`
                : how.source === 'vertical-group'
                  ? `Oriented model Z-up from its ${how.cameras} vertical cameras (aerial; the cameras' main look is ${how.viewTiltDeg.toFixed(1)}° off the ground plane — mostly obliques)`
                  : how.source === 'ground-plane'
                    ? `Oriented model Z-up from the ground plane (aerial; every camera looks obliquely, the main look ${how.viewTiltDeg.toFixed(1)}° off it)`
                    : 'Oriented model Z-up from the mean viewing direction (aerial: cameras above ground)',
              'info',
              'Sparse',
            )
            // Photos taken from the ground look up, so "cameras look down" turned
            // the model over: say so, the scene type (fixed at creation) is likely wrong.
            if (camerasLookUp([...camMap.values()], [0, 0, 1]))
              log(
                'The photos look up at their subject, as from the ground, so the aerial orientation has probably put the model upside down. If these are not aerial photos, make a new project with the scene type Object capture.',
                'warn',
                'Sparse',
              )
          }
        }
        if (base) {
          // The same model with more cameras: its name, display and stamp carry over, so
          // what was built from its cameras (which did not move) stays current.
          upsertSparseCloud(camMap, pts, {
            replaceId: base.id,
            asMain: true,
            name: base.name,
            keepStamp: true,
            calibration: calibrationFor(camMap, result.summary),
            pairCheck: result.pairCheck ?? null,
          })
          const grown = mainSparseCloud.value
          if (grown && base.style !== undefined) grown.style = base.style
          if (grown && base.visible !== undefined) grown.visible = base.visible
        } else {
          upsertSparseCloud(camMap, pts, {
            calibration: calibrationFor(camMap, result.summary),
            heldFrame: heldFrameOf(result.summary?.demHold, survey, upTurn, demHoldRequest),
            pairCheck: result.pairCheck ?? null,
          })
          // A secondary component that could not satisfy the conservative shared-camera
          // alignment gates is still a valid reconstruction. Preserve it as a separate
          // sparse cloud rather than discarding it or forcing it into the primary frame.
          clouds.value = clouds.value.filter((c) => !(c.kind === 'sparse' && c.secondary))
          for (const [si, model] of (result.secondaryModels || []).entries()) {
            let secondaryCameras = model.cameras
            let secondaryPoints = model.points
            if (projects.currentSceneType === 'aerial') {
              const R = aerialUpRotation(secondaryCameras)
              if (R)
                ({ cameras: secondaryCameras, points: secondaryPoints } = rotateReconstruction(
                  secondaryCameras,
                  secondaryPoints,
                  R,
                  { inPlace: true },
                ))
            }
            upsertSparseCloud(secondaryCameras, secondaryPoints, {
              replaceId: null,
              asMain: false,
              select: false,
              secondary: true,
              name: model.name || `Secondary sparse ${si + 1}`,
              // Its own lens: a secondary model self-calibrates on its own.
              calibration: calibrationFor(secondaryCameras, model.summary ?? result.summary),
              pairCheck: model.pairCheck ?? null,
            })
          }
        }
        if (!base) await invalidateSparseDependents()
        // Which images each extension added, kept across them for the Quality Report.
        const extensions = base
          ? [
              ...(summary.value?.extensions ?? []),
              {
                date: result.summary?.date ?? new Date().toISOString(),
                existingCameras: extendMode,
                added: result.summary?.extension?.addedNames ?? [],
                notAdded: result.summary?.extension?.notAdded ?? [],
              },
            ]
          : null
        // Retire the outgoing summary into the run history before overwriting it, so
        // "vs previous run" compares against what was on screen a moment ago (WS5).
        if (summary.value) {
          summaryHistory.value = [...summaryHistory.value, summary.value].slice(-SUMMARY_HISTORY_MAX)
        }
        // Images added to a model held by a camera rig: the extension solves without
        // one, but the model keeps it for the adjustments that follow.
        const baseRig = base ? runBasis({ summary: summary.value, model: base, images: images.value }).rig : null
        summary.value = result.summary
          ? { ...result.summary, ...(baseRig ? { rig: baseRig } : {}), ...(extensions ? { extensions } : {}) }
          : null
        // Named in the accuracy recorded after the next fit (accuracySnapshot.js).
        if (lastModelChange)
          lastModelChange.value = `Sparse Model: ${(result.summary?.nCameras ?? 0).toLocaleString('en')} cameras`
        healthDirty.value++
        reconStatus.value = 'done'
        // The focal weakly fixed by survey-grade positions over a flat nadir block
        // (focalHeight.js): the heights can be off by the flying height × the focal error.
        const focalNote = base ? '' : focalHeightNote(result.summary?.focalHeight)
        if (focalNote) log(focalNote, 'warn', 'Sparse')
        // The photos it was given that are not in the model, and why, so a user does
        // not have to work it out from the report (one line; each photo at debug).
        if (!base) {
          const given = images.value.filter((img) => isImageEnabled(img))
          const leftOut = leftOutPhotos(given, {
            inModel: camMap,
            graph: completedMatchGraphHealth(
              useMatchesStore().matchStore.values(),
              images.value.map((img) => img.uuid),
            ),
            otherModel: secondaryModelOf(clouds.value),
          })
          for (const p of leftOut)
            log(
              `${p.name}: not in the sparse model (${unregisteredReason(p.facts) ?? 'reason not known'})`,
              'debug',
              'Sparse',
            )
          const line = leftOutSummary(
            leftOut.map((p) => p.facts),
            given.length,
          )
          if (line) log(line, 'warn', 'Sparse')
        }
        const saved = await save()
        // Control that did not hold the block (bundleSession.js refusedSolves): the model
        // was left as the photos alone shaped it at that step.
        const refusedNote = refusedControlNote(result.summary?.refusedSolves)
        log(
          saved
            ? `Sparse model: ${pluralize(result.summary?.nCameras ?? 0, 'camera')}, ${(result.summary?.nPoints ?? 0).toLocaleString('en')} tie points, saved` +
                refusedNote
            : 'The sparse model is in memory but could not be saved to project storage',
          saved ? 'success' : 'warn',
          'Sparse',
        )
        if (base) {
          const ext = result.summary?.extension ?? {}
          log(
            `Added ${pluralize(ext.added ?? 0, 'image')} to the model; its ${pluralize(ext.modelCameras ?? 0, 'camera')} stayed where they were` +
              (extendMode === 'fixed' && hasSparseProducts()
                ? '. Depth maps, clouds and rasters built from them stay current; build depth maps again to cover the new images.'
                : '.'),
            'success',
            'Sparse',
          )
          if (ext.notAdded?.length)
            log(
              `${pluralize(ext.notAdded.length, 'image')} could not be added: ${ext.notAdded.slice(0, 8).join(', ')}` +
                `${ext.notAdded.length > 8 ? ', …' : ''} (too few matches to the model, or a pose that did not fit)`,
              'warn',
              'Sparse',
            )
          // Refined: every camera may move now that the new ones are in (Optimize cameras).
          if (extendMode === 'refined' && mainSparseCloud.value) {
            const grown = mainSparseCloud.value
            await editClouds({
              mode: 'optimize',
              sourceIds: [grown.id],
              settings: { createdAt: grown.createdAt, refine: OPTIMIZE_CAMERAS_DEFAULTS.refine },
            })
            if (summary.value && !summary.value.extensions) summary.value = { ...summary.value, extensions }
          }
        }
        // A model merged from pieces: each secondary piece was placed by a similarity onto
        // the primary, so its cameras never met the GCPs or camera positions in a solve.
        // One solve over the whole model, held to them, closes that (refused, with the
        // model unchanged, past the same safety bound as any held solve).
        const merged = !base && (result.summary?.secondaryMerges?.length ?? 0) > 0
        if (merged && mainSparseCloud.value && (survey.gcps.length >= 3 || survey.cameraPriors.length >= 3)) {
          const model = mainSparseCloud.value
          await editClouds({ mode: 'anchor', sourceIds: [model.id], settings: { createdAt: model.createdAt } })
        }
      } else {
        reconStatus.value = result.status === 'error' ? 'error' : 'idle'
      }
    } catch (err) {
      if (isAbort(err)) {
        log(`Reconstruction cancelled (${err.message})`, 'info', 'Sparse')
        reconStatus.value = 'idle'
      } else {
        log(`Sparse Model failed: ${err?.message ?? err}`, 'error', 'Sparse')
        reconStatus.value = 'error'
      }
    } finally {
      stopMemoryWatchdog()
      liveSparse.value = null
      sparseRunning.value = false
      // Released for this run and no model landed: put the saved one back.
      await recoverReleasedModel()
    }
  }

  // A worker snapshot (core/sfm/liveSnapshot.js) as a cloud the 3D view can draw. An
  // aerial model is turned Z-up as the finished one will be, so the view does not
  // flip at the end; an extension is in the model's frame already.
  let liveInModelFrame = false
  function showLive({ cameras: list, pos, col }) {
    const n = pos.length / 3
    let cameras = new Map(list.map(({ uuid, R, t, K }) => [uuid, { R, t, K }]))
    let points = new SparsePoints({
      pos,
      col,
      vcount: new Uint32Array(n),
      vcam: new Uint32Array(0),
      vkp: new Uint32Array(0),
    })
    if (!liveInModelFrame && projects.currentSceneType === 'aerial' && cameras.size >= 2) {
      const R = aerialUpRotation(cameras)
      if (R) ({ cameras, points } = rotateReconstruction(cameras, points, R, { inPlace: true }))
    }
    liveSparse.value = { cameras: markRaw(cameras), points: markRaw(points) }
  }

  return {
    surveyConstraintInput,
    demHoldInput,
    reconstruct,
  }
}
