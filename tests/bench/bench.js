// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Headless pipeline bench: the real Pinia stores, worker pool and WebGPU matcher,
// driven without the UI. scripts/bench/websfm/run-bench.mjs loads this page in Chrome and
// calls window.bench.* in order. Every useLog line is mirrored to the browser console
// as `@@LOG {json}`, so the runner can write it out in the dev console's export format.
//
// Settings resolve exactly as the modals do: the user-facing defaults (plus a preset
// delta if one is named) with the caller's overrides last. A bench must not quietly run
// different settings from the app, or its numbers stop meaning anything. The processing
// stages (detect, match, sparse, depth, dense, DEM, ortho, mesh, decimate, texture) run
// through the app's own path (usePipelineHost) as `websfm.run('run_detect', …)`, so the
// app resolves and checks their settings; only a sparse stage held to a reference DEM
// (`demHold`, a dialog of its own) still calls the store.
import { createPinia, setActivePinia } from 'pinia'
import { createApp, h } from 'vue'
import FindGcpsModal from '/src/components/modals/georef/FindGcpsModal.vue'
import '/src/style.css'
import { useLog } from '/src/composables/useLog.js'
import { useProjectsStore } from '/src/stores/useProjectsStore.js'
import { useImagesStore } from '/src/stores/useImagesStore.js'
import { useSensorsStore } from '/src/stores/useSensorsStore.js'
import { useMatchesStore } from '/src/stores/useMatchesStore.js'
import { useReconstructionStore } from '/src/stores/useReconstructionStore.js'
import { usePosesStore } from '/src/stores/usePosesStore.js'
// Every other registered project store, so a reopen restores what the app restores.
import { useExternalStore } from '/src/stores/useExternalStore.js'
import { useFootprintsStore } from '/src/stores/useFootprintsStore.js'
import { parseGeoJson, geoJsonToFootprints, guessNameKey } from '/src/core/io/geojson.js'
import { useGcpsStore } from '/src/stores/useGcpsStore.js'
import '/src/stores/useLogStore.js'
import '/src/stores/useMeasurementsStore.js'
import '/src/stores/useScaleBarsStore.js'
import '/src/stores/useWorkflowsStore.js'
import { restoreProjectStores } from '/src/stores/projectStores.js'
import * as opfs from '/src/utils/opfs.js'
import { flushPersistence } from '/src/utils/persistence.js'
import { useComputeSettings } from '/src/composables/useComputeSettings.js'
import { RECONSTRUCT_DEFAULTS, RECONSTRUCT_PRESETS } from '/src/core/defaults.user.js'
import { flexGlueModelIds } from '/src/core/features/flexglue.js'
import { learnedDetector, lightGlueModelIdFor } from '/src/core/features/learnedDetectors.js'
import { LOD_MIN_POINTS } from '/src/core/lod/build.js'
import { MODEL_CACHE_NAME, modelUrl } from '/src/core/models/registry.js'
import { cameraPositionCheck, gcpCheck } from '/src/core/eval/positionCheck.js'
import { applySimilarity, frameFromSimilarity } from '/src/core/products/georef.js'
import { frameFromSpec } from '/src/core/products/frameSpec.js'
import { makeFrameModelResolver, gcpsInPinholeFrame } from '/src/core/sfm/displayFrame.js'
import { triangulateGcp } from '/src/core/sfm/gcpTriangulation.js'
import { encodeSfmInputParts } from './sfmInputDump.js'
import { demToGeoTiff } from '/src/core/products/exporters.js'
import { crsTagInfo } from '/src/core/products/geotiff.js'
import { emptyFiducialCalibration, calibratedFiducialPairs } from '/src/core/sfm/fiducialModel.js'
import {
  fitFiducialTransform,
  estimateBatchFiducialLayout,
  validateFiducialCalibration,
} from '/src/core/sfm/fiducialCalibration.js'
import { RESEAU_DEFAULTS, PANORAMIC_DEFAULTS, COREG_DEFAULTS } from '/src/core/defaults.user.js'
import { useDemCoregistration } from '/src/composables/useDemCoregistration.js'
import { useProjectMerge } from '/src/composables/useProjectMerge.js'
import { buildBorderMask } from '/src/utils/maskCanvas.js'
import { AUTO_MASK_DEFAULTS } from '/src/core/defaults.user.js'
import { useAutoMaskRun } from '/src/composables/useAutoMaskRun.js'
import { OBJECT_MODEL_IDS } from '/src/composables/useObjectMask.js'
import { overlapVisibility, chooseOverlapSubset } from '/src/core/sfm/reduceOverlap.js'
import { FIDUCIAL_SPOT_DEFAULTS, VIDEO_IMPORT_DEFAULTS } from '/src/core/defaults.user.js'
import { analysisTimes, intervalTimes, selectKeyframes } from '/src/core/io/videoFrames.js'
import { openVideoSource, analyzeVideo, extractVideoFrames } from '/src/utils/videoSource.js'
import { installBrowserCoreIo } from '/src/utils/installCoreIo.js'
import { usePipelineHost } from '/src/composables/usePipelineHost.js'
import { bindConsole } from '/src/composables/useCommands.js'
import { installScriptApi } from '/src/composables/useOperations.js'
import { workflowSettingKeys } from '/src/core/workflow.js'
import { parseTuningKey, checkTuningValue, getPath, TUNING_CHOICES } from '/src/core/help/consoleSettings.js'
import { editFlag, tuningOverrides } from '/src/stores/tuningOverrides.js'

// The network, app storage and model cache for core modules (core/coreIo.js), as main.js installs them.
installBrowserCoreIo()

// SfM input capture (config `dumpSfmInput`): the next `reconstruct` op posted to a
// worker is encoded before it is sent (its match buffers are transferred, so they
// are only readable here), then handed to the runner as a download. Node replays it
// through reconstruct() as a real-data golden scene (src/core/sfm/sfmGolden.test.js).
let sfmCaptureArmed = false,
  sfmCapture = null
// The last reconstruction's camera-GPS fit (SfM → local ENU): later stages put their
// points in that frame for the node-side LiDAR comparison (densePointsEnu).
let lastPositionCheck = null
// The camera-GPS fit of a sparse cloud's cameras. Independent shape check when the
// images carry GNSS the solve never used (EXIF; the bench imports no poses, so there are
// no camera priors): see positionCheck.js. Reference positions (a survey file) win over
// EXIF when the config supplies them.
function positionCheckOf(cloud) {
  if (!cloud?.cameras) return null
  const positions = reference?.positions
    ? new Map(
        images.images
          .filter((i) => reference.positions[stem(i.name)])
          .map((i) => [i.uuid, reference.positions[stem(i.name)]]),
      )
    : new Map(
        images.images
          .filter(
            (i) =>
              Number.isFinite(i.meta?.gpsLat) && Number.isFinite(i.meta?.gpsLon) && Number.isFinite(i.meta?.gpsAlt),
          )
          .map((i) => [i.uuid, { lat: i.meta.gpsLat, lon: i.meta.gpsLon, alt: i.meta.gpsAlt }]),
      )
  return cameraPositionCheck(cloud.cameras, positions, { leverArm: reference?.leverArm ?? null })
}
const postMessage = Worker.prototype.postMessage
Worker.prototype.postMessage = function (message, ...rest) {
  if (sfmCaptureArmed && message?.op === 'reconstruct') {
    sfmCaptureArmed = false
    // Straight into a Blob from views of the payload (before its buffers are transferred):
    // no copy in the page heap, whose usage the sparse watchdog reads, and no single
    // ArrayBuffer over the 2 GB a Blob part may hold.
    sfmCapture = new Blob(encodeSfmInputParts(message.args[0], { copy: false }), { type: 'application/octet-stream' })
  }
  return postMessage.call(this, message, ...rest)
}

const pinia = createPinia()
setActivePinia(pinia)
const { onLog, takePending, log } = useLog()
onLog(() => {
  for (const e of takePending()) console.log('@@LOG ' + JSON.stringify(e))
})

const projects = useProjectsStore()
const images = useImagesStore()
const sensorsStore = useSensorsStore() // its watcher groups images into EXIF sensors, as in the app
const matches = useMatchesStore()
const recon = useReconstructionStore()
const poses = usePosesStore()
const gcpsStore = useGcpsStore()

// The app's run path without its window (composables/usePipelineHost.js), and
// window.websfm on it: a stage moved onto the operation registry runs exactly as a
// script's `websfm.run` does in the app, its settings resolved and checked by the app.
const host = usePipelineHost()
bindConsole({ env: host.consoleEnv })
const websfm = installScriptApi(window)
// Run an operation; a refusal or a failed run fails the stage with the app's reason.
async function runOperation(id, input) {
  const r = await websfm.run(id, input)
  if (!r.ok) throw new Error(`${r.console ?? id}: ${r.reason ?? (r.cancelled ? 'cancelled' : 'failed')}`)
  return r
}

// A stage's keys that are no dialog setting but an internal tuning value (`sfm.secondaryMinImages`,
// `sfm.baSolver.direct`) are set as Debug ▸ Flags sets them, checked as the console's `set`
// checks them, for this stage only: the run logs them as changed flags. A key that is
// neither fails the stage. → restore().
function setFlags(group, flags) {
  const leaves = []
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, [...path, k])
      else leaves.push([[...path, k], v])
    }
  }
  walk(flags, [])
  const set = []
  for (const [path, value] of leaves) {
    const key = [group, ...path].join('.')
    const k = parseTuningKey(key)
    if (k.error) throw new Error(`${key}: no setting of the dialog, and ${k.error}`)
    const v = checkTuningValue(value, k.def, TUNING_CHOICES[key] ?? null)
    if (v.error) throw new Error(`${key} ${v.error}`)
    set.push([path, getPath(tuningOverrides(group), path)])
    editFlag(group, path, v.value)
  }
  return () => {
    for (const [path, old] of set.reverse()) editFlag(group, path, old)
  }
}

// Settings ▸ Compute for one stage: a config's `memBudgetBytes` (the memory limit) and
// `useGpu` are this machine's settings in the app, not a run's, so a stage sets them as
// Settings does and puts them back after it. → restore().
function setCompute({ memBudgetBytes, useGpu } = {}) {
  const c = useComputeSettings()
  const was = { gb: c.memBudgetGb.value, auto: c.memBudgetAuto.value, gpu: c.useGpu.value }
  if (memBudgetBytes > 0) c.setMemBudgetGb(memBudgetBytes / 1024 ** 3)
  if (useGpu != null) c.setUseGpu(useGpu)
  return () => {
    if (was.auto) c.resetMemBudgetAuto()
    else c.setMemBudgetGb(was.gb)
    c.setUseGpu(was.gpu)
  }
}

// One stage through the operation registry, as a script runs it: the keys `run <stage>` takes
// are its input; any other key is a flag of `group` (Debug ▸ Flags) for this stage, and a
// stage whose dialog has no flags refuses it; `memBudgetBytes` and `useGpu` are Settings ▸
// Compute for this stage. → { settings, console, seconds }.
async function runStage(id, block, group, { memBudgetBytes, useGpu, ...overrides } = {}) {
  const input = {}
  const flags = {}
  const keys = workflowSettingKeys(block)
  for (const [k, v] of Object.entries(overrides)) (keys.has(k) ? input : flags)[k] = v
  if (!group && Object.keys(flags).length)
    throw new Error(`${Object.keys(flags).join(', ')}: no setting of ${id}, which takes no flags`)
  const restoreCompute = setCompute({ memBudgetBytes, useGpu })
  const t0 = performance.now()
  let run
  try {
    const restoreFlags = group ? setFlags(group, flags) : () => {}
    try {
      run = await runOperation(id, input)
    } finally {
      restoreFlags()
    }
  } finally {
    restoreCompute()
  }
  const settings = {
    ...input,
    ...flags,
    ...(memBudgetBytes > 0 ? { memBudgetBytes } : {}),
    ...(useGpu != null ? { useGpu } : {}),
  }
  return { settings, console: run.console, seconds: (performance.now() - t0) / 1000 }
}

// FNV-1a over a mesh's vertex positions and triangle indices: two runs' meshes compare
// at a glance.
function meshDigest(m) {
  if (!m?.pos || !m?.idx) return null
  let h = 2166136261
  const n = m.nVerts ?? m.pos.length / 3
  for (const a of [m.pos.subarray(0, n * 3), m.idx]) {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0
  }
  return h.toString(16)
}

const withPreset = (defaults, presets, preset) => ({ ...defaults, ...(preset ? presets[preset] : {}) })
const report = () => {}
// A local fetch can fail transiently under load; three tries before giving up.
const fetchRetry = async (url, tries = 3) => {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.blob()
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`, { cause: e })
      await new Promise((r) => setTimeout(r, 500 * i))
    }
  }
}
const stem = (n) => n.replace(/.[^.]+$/, '').toLowerCase()
// The sensor-table fields a run's `sensor` override may set, and each sensor's values
// before the first override, so a later run without one starts from the EXIF grouping.
const SENSOR_OVERRIDE_FIELDS = [
  'focal',
  'focalUnit',
  'cx',
  'cy',
  'k1',
  'k2',
  'k3',
  'k4',
  'k5',
  'k6',
  'p1',
  'p2',
  'distortionModel',
]
const sensorBase = {}
let demTiff = null
let reference = null // scripts/bench/lib/reference.mjs: { positions, leverArm, gcps }

// Checkpoints: every reference GCP triangulated from its marks through the app's own
// path (marks → pinhole frame → N-view triangulation), then through the camera-position
// similarity into ENU and compared with its survey. The solve never saw them.
// `offsetPx` shifts every mark (on top of the loader's markOffsetPx) to score another
// pixel convention against the same cameras.
// Camera centres through the app's own georeference (pose fit, GCP fit or a DEM-held
// frame) into the project CRS, against `truth` ([{ p: pose, x, y, z }]): the absolute
// error a user's products carry.
async function appCameraCheckOf(cloud, truth) {
  const { isGeographic } = await import('/src/core/crs.js')
  const { cameraCenter } = await import('/src/core/sfm/geometry.js')
  const g = cloud && !isGeographic(projects.currentCrs) ? await recon.georeference() : null
  if (!g) return null
  const uuidOf = new Map(images.images.map((im) => [im.id, im.uuid]))
  const d = truth
    .map((t) => {
      const cam = cloud.cameras.get(uuidOf.get(t.p.imageId))
      if (!cam || !Number.isFinite(t.z)) return null
      const q = applySimilarity(g.sim, cameraCenter(cam))
      return [q[0] - t.x, q[1] - t.y, q[2] - t.z]
    })
    .filter(Boolean)
  const rmsOf = (v) => (v.length ? Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length) : null)
  return {
    method: g.method,
    count: d.length,
    rmsH: rmsOf(d.map((v) => Math.hypot(v[0], v[1]))),
    rmsV: rmsOf(d.map((v) => v[2])),
    meanU: d.length ? d.reduce((a, v) => a + v[2], 0) / d.length : null,
  }
}

// The sparse points seen in ≥ 3 photos, through the app's own georeference, against a
// reference DEM (`raster`: name or its start) inside a polygon layer (`layer`: name),
// e.g. rock left out of a Hold to a reference DEM: median, NMAD and RMS of point − DEM.
async function demCheckOf(cloud, { raster, layer = null }) {
  const { useExternalStore } = await import('/src/stores/useExternalStore.js')
  const { demLayerTest } = await import('/src/composables/demLayerTest.js')
  const { isGeographic } = await import('/src/core/crs.js')
  const ext = useExternalStore()
  const crs = projects.currentCrs
  const g = cloud && !isGeographic(crs) ? await recon.georeference() : null
  if (!g) return { error: 'no georeference in a projected CRS' }
  const meta = ext.rasters.find((r) => r.kind === 'dem' && (r.name === raster || r.name.startsWith(raster)))
  if (!meta) return { error: `no reference DEM "${raster}"` }
  const set = layer ? useFootprintsStore().sets.find((l) => l.name === layer) : null
  if (layer && !set) return { error: `no layer "${layer}"` }
  const include = set ? await demLayerTest({ crs }, [set], crs) : null
  const sampler = await ext.referenceDemSampler(meta.id, crs, { strict: true, datum: g.verticalDatum ?? 'unknown' })
  const pts = cloud.points
  const dz = []
  for (let i = 0; i < pts.length; i++) {
    if (pts.viewCount(i) < 3) continue
    const q = applySimilarity(g.sim, pts.xyz(i))
    if (include && !include(q[0], q[1])) continue
    const h = sampler.sample(q[0], q[1])
    if (h == null || !Number.isFinite(h)) continue
    dz.push(q[2] - h)
  }
  if (!dz.length) return { method: g.method, count: 0 }
  const sorted = [...dz].sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  const dev = dz.map((v) => Math.abs(v - median)).sort((a, b) => a - b)
  return {
    method: g.method,
    count: dz.length,
    median,
    nmad: 1.4826 * dev[dev.length >> 1],
    rms: Math.sqrt(dz.reduce((a, v) => a + v * v, 0) / dz.length),
    datum: g.verticalDatum ?? 'unknown',
    conversion: sampler.conversion ?? null,
  }
}

async function checkpoints(cloud, pc, offsetPx = 0) {
  const imgByStem = new Map(images.images.map((i) => [stem(i.name), i]))
  const imagesById = new Map(images.images.map((i) => [i.id, i]))
  const gcps = reference.gcps.map((g) => ({
    ...g,
    id: g.label,
    observations: g.marks
      .map((m) => {
        const im = imgByStem.get(m.image)
        return im ? { imageId: im.id, px: m.px + offsetPx, py: m.py + offsetPx } : null
      })
      .filter(Boolean),
  }))
  const frameModel = makeFrameModelResolver({ summary: recon.summary, sensors: sensorsStore.sensors })
  const inFrame = gcpsInPinholeFrame(gcps, { imagesById, sparseCameras: cloud.cameras, frameModel })
  const tri = []
  for (const g of inFrame) {
    const camerasByImageId = new Map()
    for (const o of g.observations) {
      const cam = cloud.cameras.get(imagesById.get(o.imageId)?.uuid)
      if (cam) camerasByImageId.set(o.imageId, cam)
    }
    const t = await triangulateGcp(g.observations, camerasByImageId)
    const rp = (t?.perViewReprojPx ?? []).map((v) => v.reprojPx).filter((v) => v != null)
    tri.push({
      label: g.label,
      lat: g.lat,
      lon: g.lon,
      h: g.h,
      views: camerasByImageId.size,
      sfm: t ? [t.x, t.y, t.z] : null,
      maxReprojPx: rp.length ? Math.max(...rp) : null,
    })
  }
  // The RMS leaves out reference.excludeGcps (known-bad survey or marks); the rows
  // list every GCP, the excluded ones flagged.
  const excluded = new Set(reference.excludeGcps ?? [])
  const all = gcpCheck(pc, tri)
  const r = gcpCheck(
    pc,
    tri.filter((t) => !excluded.has(String(t.label))),
  )
  const r4 = (v) => (v == null ? null : Math.round(v * 1e4) / 1e4)
  // The same points through the app's own georeference (what a user's products are
  // built in: a pose fit, a GCP fit or a DEM-held frame) into the project CRS, against
  // each GCP's survey converted to it; heights as declared (both ellipsoidal here).
  let app = null
  const { isGeographic, transform } = await import('/src/core/crs.js')
  const g = offsetPx === 0 && !isGeographic(projects.currentCrs) ? await recon.georeference() : null
  if (g) {
    const d = tri
      .filter((t) => t.sfm && !excluded.has(String(t.label)))
      .map((t) => {
        const q = applySimilarity(g.sim, t.sfm)
        const [x, y] = transform([t.lon, t.lat], 'EPSG:4326', g.crs)
        return [q[0] - x, q[1] - y, q[2] - t.h]
      })
    const rmsOf = (v) => (v.length ? Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length) : null)
    app = {
      method: g.method,
      count: d.length,
      rmsH: r4(rmsOf(d.map((v) => Math.hypot(v[0], v[1])))),
      rmsV: r4(rmsOf(d.map((v) => v[2]))),
      meanU: r4(d.length ? d.reduce((a, v) => a + v[2], 0) / d.length : null),
    }
  }
  return {
    count: r.count,
    of: r.of,
    excluded: [...excluded],
    app,
    rmsH: r4(r.rmsH),
    rmsV: r4(r.rmsV),
    meanE: r4(r.meanE),
    meanN: r4(r.meanN),
    meanU: r4(r.meanU),
    rows: all.rows.map(
      (row, i) =>
        `${row.label}${excluded.has(String(row.label)) ? ' (excluded)' : ''}: ${row.dE == null ? 'n/a' : `dE ${row.dE.toFixed(3)} dN ${row.dN.toFixed(3)} dU ${row.dU.toFixed(3)} m`} (${row.views} views, max reproj ${tri[i].maxReprojPx?.toFixed(2) ?? '–'} px)`,
    ),
  }
}

const until = async (pred, ms = 100) => {
  while (!pred()) await new Promise((r) => setTimeout(r, ms))
}

// A learned detector / LightGlue asks for consent before its weights load
// (useModelsStore.ensureReady), and a fresh bench profile has an empty Cache Storage,
// so the run would wait on a dialog nobody sees. Do what the consent does: put the
// served file (public/models/, copied into the frozen build) into the cache under the
// URL the app resolves, so ensureReady finds it and loads it unchanged.
// How far Find GCPs candidates sit from where the pose georeference puts their own
// sparse points: the median/p90/max distance and the mean offset (a shared shift
// is the reference's or the poses' datum, not the matcher's scatter).
function candidateTruth(candidates, points, frame, poseRms) {
  const d = candidates.map((c) => {
    const [x, y] = frame.fromSfm(points.xyz(c.pointIndex))
    return [c.x - x, c.y - y]
  })
  if (!d.length) return { n: 0 }
  const r = d.map(([dx, dy]) => Math.hypot(dx, dy)).sort((a, b) => a - b)
  const mean = [0, 1].map((k) => d.reduce((s, v) => s + v[k], 0) / d.length)
  const rest = d.map(([dx, dy]) => Math.hypot(dx - mean[0], dy - mean[1])).sort((a, b) => a - b)
  return {
    n: d.length,
    median: r[r.length >> 1],
    p90: r[Math.floor(r.length * 0.9)],
    max: r.at(-1),
    meanOffset: mean,
    scatterMedian: rest[rest.length >> 1],
    over100: r.filter((v) => v > 100).length,
    poseFitRms: poseRms,
  }
}

async function provideModels(ids) {
  const cache = await caches.open(MODEL_CACHE_NAME)
  for (const id of ids) {
    const url = modelUrl(id)
    if (await cache.match(url)) continue
    const resp = await fetch(url)
    const type = resp.headers.get('content-type') ?? ''
    if (!resp.ok || type.toLowerCase().includes('text/html'))
      throw new Error(`model ${id}: ${url} is not served — place it in public/models/`)
    await cache.put(url, resp)
  }
}

// Live JS heap after a forced GC (the runner starts Chrome with --expose-gc).
async function liveHeap() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc()
    await new Promise((r) => setTimeout(r, 200))
    globalThis.gc()
  }
  return performance.memory?.usedJSHeapSize ?? null
}

let findGcpsUi = null

// Three standard normal draws seeded by a string (a photo's name): the same noise for the
// same photo in every run, so variants and branches compare on one perturbation.
function gaussians(key) {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0
  const rnd = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0
    return (h + 0.5) / 4294967296
  }
  return [0, 1, 2].map(() => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()))
}

window.bench = {
  // What the page holds per item, after a GC: the counts that scale the renderer's
  // V8 heap (TODO ▸ MEM). Counts, not estimates — compare with heapBytes. Keypoints and
  // matches load on demand (TODO ▸ SC-2/SC-3): `keypoints`/`matchTuples` are what the
  // project holds, `resident` what is in memory now (LRU caches; pinned = unsaved).
  async inventory() {
    let keypoints = 0,
      kpImages = 0
    for (const i of images.images) {
      const n = i.kpStatus === 'done' ? (i.kpCount ?? 0) : 0
      keypoints += n
      if (n) kpImages++
    }
    let pairs = 0,
      matchTuples = 0
    for (const e of matches.matchStore.values()) {
      pairs++
      matchTuples += e.nMatches ?? 0
    }
    const kc = images.keypointCacheStats(),
      mc = matches.matchCacheStats()
    const resident = {
      keypointImages: kc.entries,
      keypointBytes: kc.bytes,
      keypointPinnedBytes: kc.pinnedBytes,
      matchPairs: mc.entries,
      matchBytes: mc.bytes,
      matchPinnedBytes: mc.pinnedBytes,
    }
    const clouds = recon.clouds.map((c) => ({
      kind: c.kind,
      name: c.name,
      points: c.kind === 'sparse' ? (c.points?.length ?? 0) : (c.count ?? 0),
      posType: c.pos?.constructor?.name ?? null,
      ...(c.texture
        ? {
            texturePages: c.texture.pages.length,
            textureBytes: c.texture.data.byteLength,
            uvs: (c.uv?.length ?? 0) / 2,
          }
        : {}),
    }))
    return {
      images: images.images.length,
      kpImages,
      keypoints,
      pairs,
      matchTuples,
      resident,
      clouds,
      depthMaps: recon.depthMapCount,
      heapBytes: await liveHeap(),
      heapLimit: performance.memory?.jsHeapSizeLimit ?? null,
    }
  },

  currentProject() {
    return projects.currentProjectId
  },
  // The most recently modified project of the profile (named `name`, if given): a kept
  // profile's reopen.
  async latestProject(name = null) {
    await projects.loadIndex()
    return (
      [...projects.projects]
        .filter((p) => !name || p.name === name)
        .sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0))[0]?.id ?? null
    )
  },

  // Which part of the georeference's evidence differs between the saved fit and the
  // project as it is now (a reopened project should match its saved fit exactly).
  async georefKey() {
    const doc = await opfs.loadReconstruction(projects.currentProjectId)
    const saved = doc?.georef?.evidenceKey ? JSON.parse(doc.georef.evidenceKey) : null
    if (!saved) return { saved: false }
    const main = recon.mainSparseCloud
    const now = JSON.parse(
      JSON.stringify({
        crs: projects.currentCrs,
        model: main ? [main.id, main.createdAt] : null,
        cameras: [...recon.sparseCameras],
        images: images.images.map((im) => [im.id, im.uuid]),
        gcps: gcpsStore.gcps,
        poses: poses.poses,
      }),
    )
    const diff = {}
    for (const k of Object.keys(saved)) {
      const a = JSON.stringify(saved[k]),
        b = JSON.stringify(now[k])
      if (a === b) continue
      let i = 0
      while (i < a.length && a[i] === b[i]) i++
      diff[k] = {
        saved: a.slice(Math.max(0, i - 80), i + 120),
        now: (b ?? 'undefined').slice(Math.max(0, i - 80), i + 120),
      }
    }
    return { saved: true, valid: !!recon.validGeoref, stored: !!recon.georef, diff }
  },

  // Import ▸ WebSfM Project from the project named `source` (made by an earlier run in the
  // same kept profile) into the open one, its model merged (core/sfm/modelMerge.js) or left
  // behind; then the merged model scored as a reconstruction is: cameras against the
  // reference positions, checkpoints from the reference marks, the app's GCP residuals.
  async mergeProject({ source, model = 'merge', align = 'auto' } = {}) {
    await projects.loadIndex()
    const src = [...projects.projects]
      .filter((p) => p.name === source && p.id !== projects.currentProjectId)
      .sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0))[0]
    if (!src) throw new Error(`mergeProject: no other project named "${source}"`)
    const before = recon.mainSparseCloud?.cameras?.size ?? 0
    // This model's georeference as the merge will find it: kept on disk, and still valid.
    const georefBefore = { stored: recon.georef?.method ?? null, valid: recon.validGeoref?.method ?? null }
    const t0 = performance.now()
    const r = await useProjectMerge().importProjectInto(
      src.id,
      () => {},
      () => false,
      { model, align },
    )
    const seconds = (performance.now() - t0) / 1000
    const cloud = recon.mainSparseCloud
    const pc = positionCheckOf(cloud)
    lastPositionCheck = pc
    const checkpointCheck =
      pc && reference?.gcps ? await checkpoints(cloud, pc).catch((e) => ({ error: String(e?.stack ?? e) })) : null
    const gcpResiduals =
      gcpsStore.gcps.length && cloud?.cameras?.size
        ? await window.bench.gcpReport().catch((e) => ({ error: String(e?.stack ?? e) }))
        : null
    const r4 = (v) => (v == null ? null : Math.round(v * 1e4) / 1e4)
    return {
      seconds,
      import: r,
      camerasBefore: before,
      georefBefore,
      cameras: cloud?.cameras?.size ?? 0,
      points: cloud?.points?.length ?? 0,
      georef: recon.georef
        ? { method: recon.georef.method, rms: r4(recon.georef.rms), count: recon.georef.count }
        : null,
      positionCheck: pc && {
        count: pc.count,
        rms3d: r4(pc.rms3d),
        rmsH: r4(pc.rmsH),
        rmsV: r4(pc.rmsV),
        maxH: r4(pc.maxH),
        maxV: r4(pc.maxV),
      },
      checkpointCheck,
      gcpResiduals,
    }
  },

  // Exclude one accepted pair, then include it again, as the match list's toggle does;
  // lists the project's matches folder after each save, so a run can check that a
  // toggle writes only a new flags file.
  async togglePair() {
    const dir = await opfs.getOpfsProjectDir(projects.currentProjectId)
    const list = async () => {
      const m = await dir.getDirectoryHandle('matches')
      const out = {}
      for await (const [name, h] of m.entries())
        if (h.kind === 'file') {
          const f = await h.getFile()
          out[name] = f.size
        }
      return out
    }
    const settle = async (prev) => {
      for (let t = 0; t < 40; t++) {
        await new Promise((r) => setTimeout(r, 250))
        const now = await list()
        if (JSON.stringify(now) !== JSON.stringify(prev)) {
          await new Promise((r) => setTimeout(r, 1000))
          return list()
        }
      }
      return list()
    }
    const pid = [...matches.matchStore.entries()].find(
      ([, e]) => e.status === 'done' && !e.weak && e.enabled !== false,
    )?.[0]
    if (!pid) throw new Error('togglePair: no accepted pair')
    const before = await list()
    const t0 = performance.now()
    matches.setPairEnabled(pid, false)
    const excluded = await settle(before)
    const excludeMs = performance.now() - t0
    matches.setPairEnabled(pid, true)
    const restored = await settle(excluded)
    const diff = (a, b) => ({
      added: Object.keys(b).filter((k) => !(k in a)),
      removed: Object.keys(a).filter((k) => !(k in b)),
    })
    return {
      pair: pid,
      excludeMs: Math.round(excludeMs),
      before,
      excluded,
      restored,
      onExclude: diff(before, excluded),
      onRestore: diff(excluded, restored),
    }
  },

  // Reopen a project in a FRESH page (the runner reloads first), through the same
  // sequence useProjectLifecycle.openProject runs: switch → sensors → images ∥ stores.
  async reopen(id) {
    // Where a slow reopen waits: the first storage access of the fresh page, the index,
    // the project switch, sensors — before images and the stores start in parallel.
    const tFirst = performance.now()
    const est = await navigator.storage.estimate().catch(() => null)
    const firstAccessMs = performance.now() - tFirst
    const tIdx = performance.now()
    await projects.loadIndex()
    const indexMs = performance.now() - tIdx
    const t0 = performance.now()
    const projectData = await projects.switchProject(id)
    if (!projectData) throw new Error('reopen: project.json missing')
    const switchMs = performance.now() - t0
    await sensorsStore.restoreSensors(id)
    const sensorsMs = performance.now() - t0 - switchMs
    const imagesDone = images
      .restoreImages(projectData.images || [], id, null, { groups: projectData.imageGroups })
      .then(() => performance.now() - t0)
    const storesDone = restoreProjectStores({ projectId: id, projectData })
    const [imagesMs, storeTimings] = await Promise.all([imagesDone, storesDone])
    return {
      seconds: (performance.now() - t0) / 1000,
      imagesSeconds: imagesMs / 1000,
      phases: {
        storageEstimateMs: Math.round(firstAccessMs),
        usageGB: est ? +(est.usage / 1024 ** 3).toFixed(2) : null,
        indexMs: Math.round(indexMs),
        switchMs: Math.round(switchMs),
        sensorsMs: Math.round(sensorsMs),
      },
      stores: Object.fromEntries(storeTimings.map(({ store, ms }) => [store, Math.round(ms)])),
      inventory: await window.bench.inventory(),
    }
  },

  // A Tools ▸ Model ▾ edit of the main sparse model ('optimize' = Optimize cameras,
  // 'sparse' = gradual selection), as the dialog submits it. Reports the focal and the
  // camera-centre fit to the reference / EXIF positions before and after.
  async modelEdit({ mode = 'optimize', settings = {} } = {}) {
    const fit = (cloud) => {
      const positions = reference?.positions
        ? new Map(
            images.images
              .filter((i) => reference.positions[stem(i.name)])
              .map((i) => [i.uuid, reference.positions[stem(i.name)]]),
          )
        : new Map(
            images.images
              .filter(
                (i) =>
                  Number.isFinite(i.meta?.gpsLat) && Number.isFinite(i.meta?.gpsLon) && Number.isFinite(i.meta?.gpsAlt),
              )
              .map((i) => [i.uuid, { lat: i.meta.gpsLat, lon: i.meta.gpsLon, alt: i.meta.gpsAlt }]),
          )
      const pc = cameraPositionCheck(cloud.cameras, positions, { leverArm: reference?.leverArm ?? null })
      return pc && { count: pc.count, rmsH: pc.rmsH, rmsV: pc.rmsV, rms3d: pc.rms3d }
    }
    const before = recon.mainSparseCloud
    if (!before) throw new Error('modelEdit: no sparse model')
    const fx = (c) => [...new Set([...c.cameras.values()].map((cam) => +cam.K.fx.toFixed(2)))]
    const was = { fx: fx(before), points: before.points.length, positions: fit(before) }
    const t0 = performance.now()
    const r = await recon.editClouds({
      mode,
      sourceIds: [before.id],
      settings: { ...settings, createdAt: before.createdAt },
    })
    const after = recon.mainSparseCloud
    return {
      seconds: (performance.now() - t0) / 1000,
      ok: !!r,
      replaced: after !== before,
      before: was,
      after: { fx: fx(after), points: after.points.length, positions: fit(after) },
    }
  },

  // A scale bar between two markers placed on real tie points: the two ≥4-view points
  // nearest opposite corners of the model, marked in every image that saw them (their
  // BA-frame pixels mapped to the click convention as Find GCPs does). The bar is
  // `factor` × their model distance, so the fitted scale is known: `factor`.
  async scaleBar({ factor = 2.5, unit = 'm' } = {}) {
    const { useScaleBarsStore } = await import('/src/stores/useScaleBarsStore.js')
    const { makePinholeToMark } = await import('/src/core/sfm/displayFrame.js')
    const bars = useScaleBarsStore()
    const cloud = recon.mainSparseCloud,
      pts = cloud.points
    const frameModel = makeFrameModelResolver({ summary: recon.summary, sensors: sensorsStore.sensors })
    let lo = -1,
      hi = -1,
      loS = Infinity,
      hiS = -Infinity
    for (let i = 0; i < pts.length; i++) {
      if (pts.pixelCount(i) < 4) continue
      const s = pts.x(i) + pts.y(i) + pts.z(i)
      if (s < loS) {
        loS = s
        lo = i
      }
      if (s > hiS) {
        hiS = s
        hi = i
      }
    }
    if (lo < 0 || hi === lo) throw new Error('scaleBar: no two ≥4-view points')
    const byUuid = new Map(images.images.map((im) => [im.uuid, im]))
    const mark = (i, name) => {
      const id = gcpsStore.addPoint({ role: 'marker', name })
      pts.forEachPixel(i, (uuid, px, py) => {
        const im = byUuid.get(uuid),
          cam = cloud.cameras.get(uuid)
        if (!im || !cam) return
        const { dist, selfCal, fiducial } = frameModel(im)
        const q = makePinholeToMark({ K: cam.K, dist, selfCal, fiducial })(px, py)
        gcpsStore.setObservation(id, im.id, im.name, q.x, q.y)
      })
      return id
    }
    const a = mark(lo, 'Bar end A'),
      b = mark(hi, 'Bar end B')
    const model = Math.hypot(...[0, 1, 2].map((k) => pts.xyz(hi)[k] - pts.xyz(lo)[k]))
    bars.addBar({
      a: { kind: 'marker', id: a },
      b: { kind: 'marker', id: b },
      knownDistance: model * factor,
      unit,
      name: 'Bench bar',
    })
    const fit = await recon.fitScaleBars()
    return {
      modelDistance: model,
      knownDistance: model * factor,
      views: [pts.pixelCount(lo), pts.pixelCount(hi)],
      scale: fit?.scale ?? null,
      fit: fit && { ...fit, bars: undefined },
    }
  },

  // Import ▸ point cloud / mesh with the dialog's defaults, from the file the runner put
  // on #bench-import-file: parsed in the worker (parseCloudFile), committed as
  // onCloudImport does. Samples the page's JS heap during the parse, which must stay
  // far below the file size (the text is read in slices in the worker).
  async importCloudFile() {
    const { parseCloudFile } = await import('/src/workers/computeClient.js')
    const { applyImportTransform } = await import('/src/core/io/cloudImport.js')
    const file = document.getElementById('bench-import-file')?.files?.[0]
    if (!file) throw new Error('importCloudFile: no file on #bench-import-file')
    // A LAS/LAZ too large to hold streams into an octree, and a large COPC file is read in
    // place, as openCloudImport decides.
    const { lasNeedsStreaming } = await import('/src/core/io/lasStream.js')
    const { copcReadsInPlace, COPC_IN_PLACE_MIN_POINTS } = await import('/src/core/lod/copc.js')
    const head = new Uint8Array(await file.slice(0, Math.min(file.size, 1 << 16)).arrayBuffer())
    if (head.length >= 100 && String.fromCharCode(...head.subarray(0, 4)) === 'LASF') {
      const off = new DataView(head.buffer).getUint32(96, true)
      const full = off > head.length ? new Uint8Array(await file.slice(0, off).arrayBuffer()) : head
      const stream = lasNeedsStreaming(full, file.size) === true
      const copc = copcReadsInPlace(full, { minPoints: stream ? 0 : COPC_IN_PLACE_MIN_POINTS })
      if (stream || copc) {
        const t0 = performance.now()
        const c = await (copc ? recon.importCopcCloud : recon.importStreamedCloud)(file, report)
        return {
          ok: !!c,
          streamed: true,
          copc,
          parseSeconds: (performance.now() - t0) / 1000,
          bytes: file.size,
          count: c?.count ?? 0,
          hasColor: !!c?.lod?.layout?.colour,
          attributes: (c?.lod?.layout?.attributes ?? []).map((a) => a.name),
        }
      }
    }
    let heapPeak = performance.memory?.usedJSHeapSize ?? 0
    const sample = setInterval(() => {
      heapPeak = Math.max(heapPeak, performance.memory?.usedJSHeapSize ?? 0)
    }, 100)
    const t0 = performance.now()
    try {
      const { parsed, stats } = await parseCloudFile(file, { onLog: (m, l, c) => useLog().log(m, l, c) })
      const parseSeconds = (performance.now() - t0) / 1000
      const ok = recon.importCloud(
        applyImportTransform(parsed, { onLog: (m, l, c) => useLog().log(m, l, c) }),
        file.name,
      )
      const c = recon.clouds[recon.clouds.length - 1]
      return {
        ok,
        parseSeconds,
        bytes: file.size,
        heapPeakBytes: heapPeak,
        stats,
        count: c?.count ?? 0,
        nVerts: c?.nVerts ?? null,
        hasColor: !!c?.col,
        attributes: Object.keys(c?.attributes ?? {}),
      }
    } finally {
      clearInterval(sample)
    }
  },

  // Model ▾ ▸ Region: the box spanning the middle `fraction` of the sparse cloud on each
  // axis (the vertical axis whole), as the toolbox's fitted-and-shrunk box. After the
  // dense stage, `regionCheck` counts the dense points outside it.
  setRegion({ fraction = 0.5 } = {}) {
    const p = recon.mainSparseCloud.points,
      lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i++)
      for (let k = 0; k < 3; k++) {
        const v = p.pos[3 * i + k]
        if (v < lo[k]) lo[k] = v
        if (v > hi[k]) hi[k] = v
      }
    const min = [0, 1, 2].map((k) => (k === 2 ? lo[k] : lo[k] + ((hi[k] - lo[k]) * (1 - fraction)) / 2))
    const max = [0, 1, 2].map((k) => (k === 2 ? hi[k] : hi[k] - ((hi[k] - lo[k]) * (1 - fraction)) / 2))
    return { ok: recon.setRegion({ min, max }), min, max }
  },
  regionCheck() {
    const r = recon.region,
      d = recon.mainDenseCloud
    if (!r || !d) return { error: 'no region or dense cloud' }
    let outside = 0
    for (let i = 0; i < d.count; i++) {
      const x = d.pos[3 * i],
        y = d.pos[3 * i + 1],
        z = d.pos[3 * i + 2]
      if (x < r.min[0] || x > r.max[0] || y < r.min[1] || y > r.max[1] || z < r.min[2] || z > r.max[2]) outside++
    }
    return { points: d.count, outside }
  },

  // Reprojection residuals of the main sparse model by distance from the principal point
  // (stage `radial`): per ring of r / half-diagonal, the observations' share against the
  // ring's share of the frame (coverage), the mean radial part (observed − projected,
  // + outward: a keypoint bias the lens did not absorb) and the RMS of the radial and
  // tangential parts. Pixels are BA-frame (undistorted) ones; the frame is 2cx × 2cy.
  async radial({ rings = 12, ringStep = 0.1, minViews = 2 } = {}) {
    const { projectPoint } = await import('/src/core/sfm/geometry.js')
    const c = recon.mainSparseCloud
    if (!c) throw new Error('radial: no sparse model')
    const pts = c.points
    const bins = Array.from({ length: rings }, () => ({ n: 0, sr: 0, sr2: 0, st2: 0 }))
    let total = 0,
      frameCx = 0,
      frameCy = 0,
      cams = 0
    for (const cam of c.cameras.values()) {
      frameCx += cam.K.cx
      frameCy += cam.K.cy
      cams++
    }
    frameCx /= Math.max(1, cams)
    frameCy /= Math.max(1, cams)
    for (let i = 0; i < pts.length; i++) {
      if (pts.viewCount(i) < minViews) continue
      const x = pts.x(i),
        y = pts.y(i),
        z = pts.z(i)
      pts.forEachPixel(i, (uuid, px, py) => {
        const cam = c.cameras.get(uuid)
        if (!cam) return
        const p = projectPoint(cam, x, y, z)
        if (!p) return
        const dx = px - cam.K.cx,
          dy = py - cam.K.cy,
          r = Math.hypot(dx, dy)
        if (!(r > 1)) return
        const du = px - p.u,
          dv = py - p.v
        const rad = (du * dx + dv * dy) / r,
          tan = (dv * dx - du * dy) / r
        const k = Math.min(rings - 1, Math.floor(r / Math.hypot(cam.K.cx, cam.K.cy) / ringStep))
        const b = bins[k]
        b.n++
        b.sr += rad
        b.sr2 += rad * rad
        b.st2 += tan * tan
        total++
      })
    }
    // Each ring's share of the frame, by sampling it on a grid.
    const area = new Float64Array(rings),
      G = 400,
      half = Math.hypot(frameCx, frameCy)
    for (let a = 0; a < G; a++)
      for (let b = 0; b < G; b++) {
        const dx = ((a + 0.5) / G) * 2 * frameCx - frameCx,
          dy = ((b + 0.5) / G) * 2 * frameCy - frameCy
        area[Math.min(rings - 1, Math.floor(Math.hypot(dx, dy) / half / ringStep))] += 1 / (G * G)
      }
    const r3 = (v) => Math.round(v * 1000) / 1000
    return {
      observations: total,
      rings: bins.map((b, k) => ({
        r: `${r3(k * ringStep)}–${k === rings - 1 ? '…' : r3((k + 1) * ringStep)}`,
        n: b.n,
        coverage: area[k] > 0 ? r3(b.n / Math.max(1, total) / area[k]) : null,
        meanRadialPx: b.n ? r3(b.sr / b.n) : null,
        rmsRadialPx: b.n ? r3(Math.sqrt(b.sr2 / b.n)) : null,
        rmsTangentialPx: b.n ? r3(Math.sqrt(b.st2 / b.n)) : null,
      })),
    }
  },

  // The main sparse model's Quality Report numbers (core/eval/sparseStats.js): the
  // reprojection distribution over every stored observation, cameras, points.
  async modelStats() {
    const { sparseModelStats } = await import('/src/core/eval/sparseStats.js')
    const c = recon.mainSparseCloud
    if (!c) throw new Error('modelStats: no sparse model')
    const st = sparseModelStats(c.cameras, c.points)
    return {
      cameras: c.cameras.size,
      points: c.points.length,
      observations: c.points.viewTotal,
      imported: !!c.imported,
      reproj: st.reproj,
    }
  },

  // Open a .websfm (the runner put it on the #bench-project-file input) as a NEW
  // project, the way Project ▸ Open project file does, then restore it as reopen does.
  async openProjectFile() {
    const file = document.getElementById('bench-project-file')?.files?.[0]
    if (!file) throw new Error('openProjectFile: no file on #bench-project-file')
    const t0 = performance.now()
    const id = await projects.importProject(file, { onLog: (m, l, c) => useLog().log(m, l, c) })
    const importSeconds = (performance.now() - t0) / 1000
    return { importSeconds, bytes: file.size, ...(await window.bench.reopen(id)) }
  },

  // Depth Maps: `run depth` with the config's settings, through the operation registry
  // (the app converts them as the dialog does, core/runSettings.js). `memBudgetBytes` and
  // `useGpu` are Settings ▸ Compute for this stage (setCompute, e.g. to exercise the quality
  // step-down); other keys that are no setting are `depth.…` flags (setFlags).
  async depth(opts = {}) {
    const run = await runStage('run_depth', 'compute-depth', 'depth', opts)
    // A digest of every saved depth plane (FNV-1a over the bytes, in image-name order), and
    // one per map: two runs' maps compare at a glance (the GPU path's banding must not
    // change a byte). By name, not uuid: a fresh project gives its images new uuids, so
    // uuid order changed the digest of identical maps (ETH3D office, 11-14).
    let digest = null
    const perMap = {}
    try {
      const opfs = await import('/src/utils/opfs.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const nameOf = new Map(useImagesStore().images.map((im) => [im.uuid, im.name]))
      const name = (m) => nameOf.get(m.uuid) ?? m.uuid
      const metas = [...recon.depthMapsMeta].sort((a, b) => (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))
      const entries = await opfs.loadDepthFiles(useProjectsStore().currentProjectId, metas)
      let h = 2166136261
      for (const e of entries) {
        const bytes = new Uint8Array(await e.files.depth.arrayBuffer())
        let m = 2166136261
        for (let i = 0; i < bytes.length; i++) {
          h = Math.imul(h ^ bytes[i], 16777619) >>> 0
          m = Math.imul(m ^ bytes[i], 16777619) >>> 0
        }
        perMap[name(e)] = m.toString(16)
      }
      digest = h.toString(16)
    } catch {
      // no saved maps (a project that cannot save): no digest
    }
    return {
      ...run,
      depthMaps: recon.depthMapCount,
      digest,
      perMap,
    }
  },

  // Tools ▸ Images ▾ ▸ Reduce overlap, as ReduceOverlapModal runs it: every posed image
  // is enabled first (a profile's project keeps the flags), then the photos the choice
  // leaves out are disabled. `coverage: 0` only enables them all.
  async reduceOverlap({ coverage = 3, maxAngle = 60 } = {}) {
    const imagesStore = useImagesStore()
    const cams = recon.mainSparseCloud?.cameras
    if (!cams) throw new Error('reduceOverlap: no sparse model')
    const posed = imagesStore.images.filter((im) => cams.has(im.uuid))
    imagesStore.setImagesEnabled(
      posed.map((im) => im.id),
      true,
    )
    if (!(coverage > 0)) return { enabled: posed.length, kept: posed.length }
    const cameras = posed.map((im) => {
      const c = cams.get(im.uuid)
      return {
        id: im.id,
        uuid: im.uuid,
        R: c.R,
        t: c.t,
        K: c.K,
        width: im.meta?.width || Math.round(2 * (c.K.cx + 0.5)),
        height: im.meta?.height || Math.round(2 * (c.K.cy + 0.5)),
      }
    })
    const t0 = performance.now()
    const vis = overlapVisibility(recon.mainSparseCloud.points, cameras, { maxAngle, maxPoints: 10000 })
    const keep = chooseOverlapSubset(vis, cameras.length, { coverage })
    const off = cameras.filter((c, i) => !keep[i]).map((c) => c.id)
    imagesStore.setImagesEnabled(off, false)
    await flushPersistence()
    return { enabled: cameras.length, kept: cameras.length - off.length, ms: performance.now() - t0 }
  },

  // Build Dense Cloud (`run dense`); other keys are `fuse.…` flags, `memBudgetBytes` the
  // limit, which fusion's arrays in wasm memory may use too, as in the app.
  async dense(opts = {}) {
    const run = await runStage('run_dense', 'dense', 'fuse', opts)
    // The cloud this run built (the main one), not the sum: a rebuild adds one beside the old.
    return { ...run, points: recon.mainDenseCloud?.count ?? 0 }
  },

  // Remove every dense cloud and mesh but the main dense cloud (and the meshes when
  // `meshes`), so a bench project that repeated runs filled with clouds is measured as a
  // user's would be. `all`: the main dense cloud too. A reopened profile that fuses again
  // needs it: every dense cloud open in the tab comes off fusion's memory budget, which
  // then raises the sample step by itself (a different cloud from the same settings).
  // → { removed: [names], kept: [names] }
  async pruneclouds({ meshes = false, all = false } = {}) {
    const main = all ? null : recon.mainDenseCloud?.id
    const drop = recon.clouds.filter((c) => (c.kind === 'dense' && c.id !== main) || (c.kind === 'mesh' && !meshes))
    for (const c of drop) recon.removeCloud(c.id)
    await new Promise((r) => setTimeout(r, 3000)) // the save it schedules
    return { removed: drop.map((c) => c.name), kept: recon.clouds.map((c) => `${c.kind}:${c.name}`) }
  },

  // Wait for the background level-of-detail builds (cloudLod.js buildMissing) of every
  // dense cloud held in memory, as a user who leaves the tab alone after fusion would:
  // the memory trace then covers the octree too. Up to `minutes`.
  async lod({ minutes = 30 } = {}) {
    const need = () =>
      recon.clouds.filter((c) => c.kind === 'dense' && c.pos && !c.lod && c.count >= LOD_MIN_POINTS).map((c) => c.name)
    const t0 = performance.now()
    const before = need()
    while (need().length && performance.now() - t0 < minutes * 60e3) await new Promise((r) => setTimeout(r, 2000))
    return { seconds: (performance.now() - t0) / 1000, waitedFor: before, missing: need() }
  },

  // Build DEM (`run dem`). Build DEM takes no flags.
  async dem(opts = {}) {
    // A dense cloud's octree is built in the background after fusion (cloudLod.js
    // buildMissing), and a cloud too large to copy builds its DEM from it. A user opens
    // Build DEM after that; the bench waits for it the same way (up to an hour).
    const needsLod = () => {
      const c = recon.demSource?.cloud
      return c?.kind === 'dense' && !c.lod && c.count >= LOD_MIN_POINTS
    }
    if (needsLod()) {
      const w0 = performance.now()
      while (needsLod() && performance.now() - w0 < 3600e3) await new Promise((r) => setTimeout(r, 2000))
      log(
        `Bench: waited ${((performance.now() - w0) / 1000).toFixed(0)} s for the dense cloud's octree` +
          (needsLod() ? ' (still missing — the DEM runs without it)' : ''),
        'info',
        'Products',
      )
    }
    const run = await runStage('run_dem', 'gen-dem', null, opts)
    const d = recon.dem
    return {
      ...run,
      // A DEM in blocks keeps an overview in width/height/gsd; report the product itself.
      width: d?.fullWidth ?? d?.width ?? 0,
      height: d?.fullHeight ?? d?.height ?? 0,
      gsd: d?.fullGsd ?? d?.gsd ?? null,
    }
  },

  // Build Mesh (`run mesh`) on the dialog's source; other keys are `mesh.…` flags. Its
  // Texture step textures with Settings ▸ Compute's GPU and limit (`texture: false` for
  // vertex colours).
  async mesh(opts = {}) {
    const before = new Set(recon.clouds.map((c) => c.id))
    const run = await runStage('run_mesh', 'gen-mesh', 'mesh', opts)
    // The mesh this run added (a reopened project already holds earlier ones).
    const m = recon.clouds.find((c) => c.kind === 'mesh' && !before.has(c.id))
    return { ...run, triangles: m?.count ?? 0, vertices: m?.nVerts ?? 0, digest: meshDigest(m) }
  },

  // Decimate Mesh (`run decimate`) on the main mesh. `targetTriangles` alone means Reduce to ▸
  // Triangle count, as it did before the stage ran through the registry. Takes no flags.
  async decimate(opts = {}) {
    const o = opts.targetTriangles > 0 && opts.targetMode == null ? { ...opts, targetMode: 'count' } : opts
    const before = new Set(recon.clouds.map((c) => c.id))
    const run = await runStage('run_decimate', 'decimate-mesh', null, o)
    // None when the mesh is already at or below the target (the run keeps it).
    const m = recon.clouds.find((c) => c.kind === 'mesh' && !before.has(c.id))
    return { ...run, triangles: m?.count ?? null, digest: meshDigest(m) }
  },

  // Texture Mesh (`run texture`): the main mesh (else the newest untextured one), decimated
  // first to `decimateTo` triangles when set; Settings ▸ Compute's GPU and limit. A separate
  // `decimate` stage before it does not chain: the main mesh is textured. Takes no flags.
  async texture(opts = {}) {
    const before = new Set(recon.clouds.map((c) => c.id))
    const run = await runStage('run_texture', 'texture-mesh', null, opts)
    const cloud = recon.clouds.find((c) => c.kind === 'mesh' && c.texture && !before.has(c.id))
    const src = recon.clouds.find((c) => c.id === cloud?.textureSummary?.sourceId)
    return {
      ...run,
      source: src?.name ?? cloud?.textureSummary?.sourceName ?? null,
      sourceTriangles: src?.count ?? 0,
      summary: cloud?.textureSummary ?? null,
    }
  },
  // The texture lab's inputs (scripts/bench/checks/texture-lab.mjs): the newest untextured mesh
  // and every registered camera with its frame model, as the texture run sees them.
  // → { meta (JSON), mesh bytes (pos f64 | idx u32 | col u8) } via textureDumpChunk.
  async texturedump() {
    const meshes = recon.clouds.filter((c) => c.kind === 'mesh' && !c.texture)
    const m = meshes[meshes.length - 1]
    const frameModel = makeFrameModelResolver({ summary: recon.summary, sensors: sensorsStore.sensors })
    const cams = recon.mainSparseCloud?.cameras ?? new Map()
    const views = []
    for (const im of images.images) {
      const cam = cams.get(im.uuid)
      if (!cam) continue
      const { dist, selfCal, fiducial } = frameModel(im)
      views.push({
        name: im.name,
        R: cam.R,
        t: cam.t,
        K: { fx: cam.K.fx, fy: cam.K.fy, cx: cam.K.cx, cy: cam.K.cy },
        width: im.meta?.width,
        height: im.meta?.height,
        dist,
        selfCal,
        fiducial,
        hasMask: !!im.mask,
      })
    }
    const pos = new Float64Array(m.pos),
      idx = m.idx,
      col = m.col ?? new Uint8Array(0)
    const bytes = new Uint8Array(pos.byteLength + idx.byteLength + col.byteLength)
    bytes.set(new Uint8Array(pos.buffer), 0)
    bytes.set(new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength), pos.byteLength)
    bytes.set(col, pos.byteLength + idx.byteLength)
    window.__textureDump = bytes
    return { meta: { mesh: m.name, nVerts: m.nVerts, triangles: m.count, hasCol: !!m.col, views }, size: bytes.length }
  },
  textureDumpChunk(start, n) {
    const u8 = window.__textureDump.subarray(start, start + n)
    let s = ''
    for (let k = 0; k < u8.length; k += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000))
    return btoa(s)
  },

  // Export the newest textured mesh through the worker's own mesh export (as the Export
  // dialog does) in each format; the runner reads the files back in chunks.
  async meshexport({ formats = ['glb', 'obj'] } = {}) {
    const { exportMeshFile } = await import('/src/workers/computeClient.js')
    const c = [...recon.clouds].reverse().find((x) => x.texture)
    if (!c) return { files: [] }
    window.__benchExports = []
    const files = []
    for (const format of formats) {
      const t0 = performance.now()
      const mesh = {
        nVerts: c.nVerts,
        count: c.count,
        pos: c.pos.slice(),
        idx: c.idx.slice(),
        uv: c.uv.slice(),
        ...(c.col ? { col: c.col.slice() } : {}),
      }
      const texture = {
        data: c.texture.data.slice(),
        pages: c.texture.pages.map((p) => ({ ...p })),
        groups: c.texture.groups.map((g) => ({ ...g })),
      }
      const { blob, ext } = await exportMeshFile({ mesh, format, texture, name: 'textured' })
      window.__benchExports.push(blob)
      files.push({ format, ext, size: blob.size, seconds: (performance.now() - t0) / 1000 })
    }
    return { files }
  },
  async meshexportChunk(i, start, n) {
    const u8 = new Uint8Array(await window.__benchExports[i].slice(start, start + n).arrayBuffer())
    let s = ''
    for (let k = 0; k < u8.length; k += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000))
    return btoa(s)
  },
  // The textured mesh's atlas pages (JPEG), base64 in chunks for the runner.
  texturePages() {
    const c = [...recon.clouds].reverse().find((x) => x.texture)
    return c ? c.texture.pages.map((p) => p.length) : []
  },
  texturePageChunk(page, start, n) {
    const c = [...recon.clouds].reverse().find((x) => x.texture)
    const p = c.texture.pages[page]
    const u8 = c.texture.data.subarray(p.offset + start, p.offset + Math.min(p.length, start + n))
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return btoa(s)
  },

  // Build Orthophoto (`run ortho`); returns the ortho's own quality figures (its `stats`
  // run record, core/eval/orthoStats.js). Build Orthophoto takes no flags.
  async ortho(opts = {}) {
    const run = await runStage('run_ortho', 'gen-ortho', null, opts)
    const o = recon.ortho
    return {
      ...run,
      width: o?.width ?? 0,
      height: o?.height ?? 0,
      gsd: o?.gsd ?? null,
      covered: o?.covered ?? 0,
      sampled: o?.sampled ?? 0,
      filled: o?.filled ?? 0,
      stats: o?.stats ?? null,
      cogBytes: o?.cog?.size ?? 0,
    }
  },
  // The ortho's preview PNG (≤ 2,048 px a side; the ortho itself is its stored COG),
  // base64 in chunks for the runner.
  orthoPngSize() {
    return recon.ortho?.previewBlob?.size ?? 0
  },
  orthoCogSize() {
    return recon.ortho?.cog?.size ?? 0
  },
  async orthoCogChunk(start, n) {
    const u8 = new Uint8Array(await recon.ortho.cog.slice(start, start + n).arrayBuffer())
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return btoa(s)
  },
  async orthoPngChunk(start, n) {
    const u8 = new Uint8Array(await recon.ortho.previewBlob.slice(start, start + n).arrayBuffer())
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return btoa(s)
  },

  // One export through the app's own dialog dispatch (useExports, wired from the stores
  // as App.vue wires it). The files arrive as browser downloads; the runner saves them.
  //   kind: 'cloud' | 'mesh' | 'model' | 'colmap' | 'undistorted' | 'tiles3d' | 'dem' | 'ortho'
  //   cloud: 'sparse' | 'dense' | 'mesh' — aim a cloud/mesh export at that cloud
  async exportRun({ kind, settings = {}, cloud = null, cloudName = null }) {
    const { storeToRefs } = await import('pinia')
    const { useExports } = await import('/src/composables/useExports.js')
    const recon = useReconstructionStore(),
      projects = useProjectsStore()
    const { clouds, selectedCloud, mainSparseCloud, dem, ortho, georef, summary } = storeToRefs(recon)
    const { currentProjectName, currentCrs } = storeToRefs(projects)
    const ex = useExports({
      poses: storeToRefs(usePosesStore()).poses,
      sensors: storeToRefs(useSensorsStore()).sensors,
      images: storeToRefs(useImagesStore()).images,
      matchStore: storeToRefs(useMatchesStore()).matchStore,
      clouds,
      selectedCloud,
      mainSparseCloud,
      dem,
      ortho,
      georef,
      currentProjectName,
      currentCrs,
      summary,
      // No progress bar here, and nothing to cancel.
      progress: { open() {}, report() {}, close() {}, aborted: { value: false } },
      effectiveFrameSpec: recon.effectiveFrameSpec,
    })
    // Without showSaveFilePicker (removed here, as on Firefox and Safari) a .websfm or a
    // large cloud or mesh goes out as a download, which the runner keeps; headless
    // Chromium answers the save dialog with a cancel.
    const had = Object.getOwnPropertyDescriptor(window, 'showSaveFilePicker')
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true, writable: true })
    try {
      return await runExport()
    } finally {
      if (had) Object.defineProperty(window, 'showSaveFilePicker', had)
      else delete window.showSaveFilePicker
    }
    async function runExport() {
      if (kind === 'project') {
        const t0 = performance.now()
        const r = await projects.exportProject(projects.currentProjectId, {
          includeDerived: settings.includeDerived ?? true,
          onLog: (m, l, c) => useLog().log(m, l, c),
        })
        return { seconds: (performance.now() - t0) / 1000, ...r }
      }
      if (kind === 'keypoints' || kind === 'matches') {
        // The sidebar's Keypoints / Matches JSON downloads (exports/tabular.js).
        const t0 = performance.now()
        await (kind === 'keypoints'
          ? ex.doExportKeypoints({ format: 'json', ...settings })
          : ex.doExportMatches({ format: 'json', content: 'matches', ...settings }))
        return { seconds: (performance.now() - t0) / 1000 }
      }
      // Unnamed: the newest computed cloud, the one this run made. A reopened profile still
      // holds the clouds of the runs before it, first in the list.
      const target = cloud
        ? recon.clouds.findLast(
            (c) => c.kind === cloud && (cloudName ? c.name === cloudName : !c.imported && !c.derived),
          )
        : null
      if (cloud && !target) throw new Error(`exportRun: no ${cloud} cloud`)
      // 3D Tiles writes the selected mesh or cloud: the named one is selected first.
      if (target && kind === 'tiles3d') {
        recon.selectedCloudId = target.id
        ex.exportKind.value = kind
      } else if (target) ex.openCloudExport(target.id)
      else ex.exportKind.value = kind
      // The web page takes the products by id: the main ones, unless the spec names others.
      const picked =
        kind === 'webPage'
          ? {
              orthoId: ortho.value?.id,
              demId: dem.value?.id,
              meshId: clouds.value.find((c) => c.kind === 'mesh')?.id,
              cloudId: clouds.value.find((c) => c.kind === 'dense')?.id,
            }
          : {}
      const t0 = performance.now()
      await ex.onExportRun({ ...picked, ...settings })
      return { seconds: (performance.now() - t0) / 1000 }
    }
  },

  // A COLMAP model from the files the runner put on #bench-colmap-files, read as bytes
  // as Import ▸ SfM project does (useSfmInterop): no file is ever one JS string.
  async importColmapFiles() {
    const list = [...(document.getElementById('bench-colmap-files')?.files ?? [])]
    const files = {}
    for (const f of list) files[f.name] = new Uint8Array(await f.arrayBuffer())
    const t0 = performance.now()
    const ok = recon.importColmapModel(files)
    const cloud = recon.mainSparseCloud
    return {
      ok,
      seconds: (performance.now() - t0) / 1000,
      bytes: list.reduce((n, f) => n + f.size, 0),
      cameras: cloud?.cameras?.size ?? 0,
      points: cloud?.points?.length ?? 0,
    }
  },

  // A COLMAP text model as the main sparse cloud, through the app's own import (the
  // runner reads the files): dense then runs on known poses, e.g. ETH3D's ground truth.
  async importColmap({ files }) {
    const t0 = performance.now()
    const ok = recon.importColmapModel(files)
    const cloud = recon.mainSparseCloud
    return {
      ok,
      seconds: (performance.now() - t0) / 1000,
      cameras: cloud?.cameras?.size ?? 0,
      points: cloud?.points?.length ?? 0,
    }
  },

  // The fused dense cloud's positions, `n` points from `start`, as base64 Float32 xyz —
  // the runner pulls it in chunks for a node-side comparison (scripts/bench/score/eth3d.mjs).
  denseInfo() {
    const c = recon.mainDenseCloud
    return c ? { count: c.count, posType: c.pos.constructor.name } : null
  },
  denseChunk(start, n) {
    const c = recon.mainDenseCloud
    const f = new Float32Array(c.pos.subarray(3 * start, 3 * Math.min(c.count, start + n)))
    const u8 = new Uint8Array(f.buffer)
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return btoa(s)
  },

  // The main fused dense cloud (the newest build: a rebuild adds one beside the old) in
  // the last reconstruction's positionCheck ENU frame, every
  // `stride`-th point so at most `maxPoints` come back (base64 Float32 e,n,u), for the
  // node-side LiDAR check (scripts/bench/score/lidar.mjs). Null without a GPS fit.
  densePointsEnu(maxPoints = 1_000_000) {
    const c = recon.mainDenseCloud
    // A run that reopened a project and only fused has no reconstruction of its own: fit
    // the restored model's cameras.
    const pc = (lastPositionCheck ??= positionCheckOf(recon.mainSparseCloud))
    if (!c || !pc) return null
    const stride = Math.max(1, Math.ceil(c.count / maxPoints))
    const out = new Float32Array(3 * Math.ceil(c.count / stride))
    let k = 0
    for (let i = 0; i < c.count; i += stride) {
      const q = applySimilarity(pc.sim, [c.pos[3 * i], c.pos[3 * i + 1], c.pos[3 * i + 2]])
      out[k++] = q[0]
      out[k++] = q[1]
      out[k++] = q[2]
    }
    const u8 = new Uint8Array(out.buffer, 0, 4 * k)
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return { count: c.count, stride, origin: pc.origin, b64: btoa(s) }
  },

  // A cloud in the project CRS (grid E, N and height, through the products' own frame
  // resolver), every `stride`-th point so at most `maxPoints` come back, as base64
  // Float64 xyz — for scoring points against a truth surface (synthetic blocks).
  // kind: 'sparse' (with each point's view count as a 4th value) | 'dense'.
  async cloudPointsProject({ kind = 'dense', maxPoints = 2_000_000 } = {}) {
    const resolved = await recon.effectiveFrameSpec({ crs: 'project' })
    if (resolved.source !== 'georef') return null
    const frame = frameFromSpec(resolved.frameSpec)
    const sparse = recon.clouds.find((x) => x.kind === 'sparse' && !x.imported)
    const c = kind === 'sparse' ? sparse : recon.mainDenseCloud
    if (!c) return null
    const n = kind === 'sparse' ? c.points.length : c.count
    const stride = Math.max(1, Math.ceil(n / maxPoints))
    const width = kind === 'sparse' ? 4 : 3
    const out = new Float64Array(width * Math.ceil(n / stride))
    let k = 0
    for (let i = 0; i < n; i += stride) {
      const sp = kind === 'sparse' ? c.points : null
      const q = frame.fromSfm(sp ? sp.xyz(i) : [c.pos[3 * i], c.pos[3 * i + 1], c.pos[3 * i + 2]])
      out[k++] = q[0]
      out[k++] = q[1]
      out[k++] = q[2]
      if (sp) out[k++] = sp.viewCount(i)
    }
    const u8 = new Uint8Array(out.buffer, 0, 8 * k)
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return { count: n, stride, width, crs: resolved.frameSpec?.crs ?? null, b64: btoa(s) }
  },

  // Every tie point of the computed sparse model in the project CRS, with the photos
  // that see it: CSV text (E,N,H,views,photos joined by ';'), for splitting tie points by
  // which photos triangulated them (same strip or across strips). Null without a georeference.
  async tieTracks() {
    const resolved = await recon.effectiveFrameSpec({ crs: 'project' })
    if (resolved.source !== 'georef') return null
    const frame = frameFromSpec(resolved.frameSpec)
    const sp = recon.clouds.find((x) => x.kind === 'sparse' && !x.imported)?.points
    if (!sp) return null
    const nameOf = new Map(images.images.map((im) => [im.uuid, im.name]))
    const rows = ['E,N,H,views,photos']
    for (let i = 0; i < sp.length; i++) {
      const q = frame.fromSfm(sp.xyz(i))
      const names = []
      sp.forEachView(i, (uuid) => names.push(nameOf.get(uuid) ?? uuid))
      rows.push(`${q[0].toFixed(3)},${q[1].toFixed(3)},${q[2].toFixed(3)},${names.length},${names.join(';')}`)
    }
    return { count: sp.length, crs: resolved.frameSpec?.crs ?? null, csv: rows.join('\n') + '\n' }
  },

  // The reference camera positions as imported poses (WGS84), as a user importing a
  // camera CSV would: preselection uses them; `posePriors` decides whether SfM does.
  async importReferencePoses() {
    const raw = Object.entries(reference?.positions ?? {}).map(([name, p]) => ({
      imageName: name,
      x: p.lon,
      y: p.lat,
      z: p.alt,
      ...(p.se ? { accuracyX: p.se, accuracyY: p.sn, accuracyZ: p.su } : {}),
      ...(reference.verticalDatum ? { verticalDatum: reference.verticalDatum } : {}),
    }))
    return poses.addPoses(raw, 'EPSG:4326')
  },

  // Historical blocks (config `hist`, scripts/bench/hist/): surveyed GCPs as control
  // (and every `checkEvery`-th as a checkpoint), through the GCP import's own call:
  // gcps = [{ name, x, y, z, accuracyX/Y/Z, role, observations: [{ imageName, px, py }] }]
  // in `crs` (pixel-edge marks, the app's convention).
  async setGcps({ gcps, crs }) {
    const n = await gcpsStore.addGcps(
      gcps,
      crs,
      { x: 0.5, y: 0.5, z: 0.5 },
      { convention: '1sigma', unit: 'metres', rememberDefaults: false },
      { x: 1, y: 1 },
    )
    const all = gcpsStore.gcps
    return {
      added: n,
      total: all.length,
      control: all.filter((g) => g.role === 'control').length,
      check: all.filter((g) => g.role === 'check').length,
      observations: all.reduce((k, g) => k + (g.observations?.length ?? 0), 0),
    }
  },
  // One sensor for the whole block (film scans can differ by a pixel and would split
  // into several), with the certificate's focal (mm) and the scan pitch (mm/px):
  // resolveK's focal-mm + pixelSize path. `fields` go onto the sensor as given.
  setSensor(fields) {
    const [first, ...rest] = sensorsStore.sensors
    if (!first) return null
    for (const s of rest) sensorsStore.mergeSensors(first.id, s.id)
    Object.assign(first, fields)
    // Persist through the store: a bare assignment never reached project storage, so a
    // `reopen` run lost the certificate and reconstructed from a default-FOV guess
    // (found 2026-10-19, SAT-6). Re-setting the unit saves the whole sensor.
    sensorsStore.updateSensor(first.id, 'focalUnit', first.focalUnit === 'mm' ? 'mm' : 'px')
    // A later run's `sensor` override restores to these values, not the EXIF guess.
    sensorBase[first.id] = Object.fromEntries(SENSOR_OVERRIDE_FIELDS.map((k) => [k, first[k]]))
    return {
      sensors: sensorsStore.sensors.length,
      ...Object.fromEntries(Object.keys(fields).map((k) => [k, first[k]])),
    }
  },
  // Tools ▸ Images ▾ ▸ Detect reseau (SAT-5) on the block's one sensor, as the dialog
  // runs it: the crosses of every image, the 'reseau' calibration applied. Film size
  // defaults to the first image × the scan pitch. Returns the per-image numbers and each
  // image's fit (scan px → camera mm) for the runner's truth check.
  async reseau(overrides = {}) {
    const sensor = sensorsStore.sensors[0]
    if (!sensor) return { error: 'no sensor' }
    const img0 = images.images[0],
      pitch = Number(sensor.pixelSize)
    const settings = {
      ...RESEAU_DEFAULTS,
      filmWidthMm: (img0?.meta?.width ?? 0) * pitch,
      filmHeightMm: (img0?.meta?.height ?? 0) * pitch,
      ...overrides,
    }
    const t0 = performance.now()
    const { calibration, perImage } = await images.detectReseauForSensor({ sensor, settings })
    if (calibration) sensorsStore.setFiducialCalibration(sensor.id, calibration)
    const fits = images.images
      .map((img) => {
        const fit = fitFiducialTransform(calibratedFiducialPairs(img, sensor), 'reseau', {
          spacingMm: settings.spacingMm,
        })
        return fit && { name: img.name, forward: fit.forward, residual: fit.residual }
      })
      .filter(Boolean)
    return { seconds: (performance.now() - t0) / 1000, settings, perImage, fits }
  },
  // Tools ▸ Images ▾ ▸ Detect reseau ▸ Half frames (SAT-5): every `<frame>_a` / `_b`
  // pair of the block's sensor stitched into one frame on the film grid, GCP marks
  // carried over, the halves removed — as the dialog runs it. Returns the per-pair
  // numbers and each half's fit for the runner's truth check.
  async reseauHalves(overrides = {}) {
    const sensor = sensorsStore.sensors[0]
    if (!sensor) return { error: 'no sensor' }
    const t0 = performance.now()
    const { pairs } = await images.stitchReseauHalvesForSensor({
      sensor,
      settings: { ...RESEAU_DEFAULTS, ...overrides },
    })
    const fits = pairs.flatMap((p) => p.fits ?? [])
    return {
      seconds: (performance.now() - t0) / 1000,
      images: images.images.map((i) => i.name),
      pairs: pairs.map(({ fits: _f, ...p }) => p),
      fits,
    }
  },
  // Panoramic strips (config stage `panosplit`): every scan of the one sensor cut into
  // frame-camera segments (Tools ▸ Images ▾ ▸ Split panoramic strips).
  async panoramicSplit(overrides = {}) {
    const sensor = sensorsStore.sensors[0]
    if (!sensor) return { error: 'no sensor' }
    const t0 = performance.now()
    const { removeStrips, ...settings } = { ...PANORAMIC_DEFAULTS, ...overrides }
    const { strips } = await images.splitPanoramicForSensor({ sensor, settings, removeStrips })
    return { seconds: (performance.now() - t0) / 1000, images: images.images.length, strips }
  },
  // One static mask for every image (fiducial borders, data strip): a PNG data URL,
  // opaque = excluded, transparent = kept (core/mask.js).
  async setMask(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob()
    for (const img of images.images) images.updateMask(img.id, blob, true)
    return images.images.filter((i) => i.mask).length
  },
  // A GeoJSON polygon file (config `hist.footprints` and other polygon layers), as
  // Import ▸ polygons does: linked to images by the name field when it has one.
  async importPolygons({ text, name }) {
    const parsed = parseGeoJson(text)
    if (parsed.kind !== 'polygons') return { error: `not a polygon file (${parsed.kind})` }
    const fps = geoJsonToFootprints(parsed.features, guessNameKey(parsed.propertyKeys))
    const n = await useFootprintsStore().addFootprints(fps, parsed.sourceCrs, name)
    return { polygons: fps.length, added: n, crs: parsed.sourceCrs }
  },
  // Sensors by group (config `hist.sensors`: a CSV of image, role, focal_mm, as
  // hist/tma_prep.py writes it): one sensor per group, as an imported camera group,
  // replacing the size-grouped ones. bindings = [{ name, group }].
  async groupSensors(bindings) {
    const byName = new Map(images.images.map((i) => [i.name, i]))
    const groups = [...new Set(bindings.map((b) => b.group))].sort()
    const before = sensorsStore.sensors.map((s) => s.id)
    await sensorsStore.importCameraGroups(
      groups.map((g) => ({ externalId: g, label: `Camera ${g}`, source: 'bench' })),
      bindings.flatMap((b) => (byName.has(b.name) ? [{ uuid: byName.get(b.name).uuid, cameraId: b.group }] : [])),
    )
    for (const id of before) if (!images.images.some((i) => i.sensorId === id)) sensorsStore.removeSensor(id)
    return sensorsStore.sensors.map((s) => ({
      label: s.label,
      images: images.images.filter((i) => i.sensorId === s.id).length,
    }))
  },
  // Film scans without a calibration certificate (config `hist.fiducials.batchPitchMm`):
  // the provided marks on every image, then per sensor the layout estimated from its
  // own scans at that pitch (Calibrate Fiducials ▸ batch). focalMm = { <sensor label>: mm }.
  async setFiducialsBatch({ provided, pitchMm, focalMm = {}, transform = 'affine' }) {
    const byName = new Map(images.images.map((i) => [i.name, i]))
    let applied = 0
    for (const d of provided) {
      const img = byName.get(d.imageName)
      if (!img) continue
      images.setFiducialDetection(img.id, { slot: d.slot, px: d.px, py: d.py, source: 'import' })
      applied++
    }
    const out = { applied, sensors: [] }
    for (const sensor of sensorsStore.sensors) {
      const imgs = images.images.filter((i) => i.sensorId === sensor.id)
      const cal = estimateBatchFiducialLayout(imgs, pitchMm, { focalMm: focalMm[sensor.label], transform })
      if (!cal) {
        out.sensors.push({ label: sensor.label, error: 'no layout' })
        continue
      }
      sensorsStore.setFiducialCalibration(sensor.id, cal)
      const v = validateFiducialCalibration(imgs, cal)
      out.sensors.push({
        label: sensor.label,
        images: imgs.length,
        focalMm: cal.focalMm,
        marks: cal.marks.length,
        rmsUm: v.rmsUm,
        p95Um: v.p95Um,
        failed: v.failed,
      })
    }
    return out
  },
  // Masks ▸ Rules on every photo (`automask` stage), as the dialog's Run does: the keys
  // of AUTO_MASK_DEFAULTS (`object: 'model'`, `objectMargin`, `edges` …; `existing`
  // defaults to replace). The segmentation model goes into the cache as the consent
  // would put it there. → { settings, masked: photos with a mask, seconds }
  async autoMask(opts = {}) {
    const req = { ...AUTO_MASK_DEFAULTS, existing: 'replace', ...opts }
    const b = req.border
    req.sides ??= { top: b, right: b, bottom: b, left: b }
    if (req.object === 'centre' || req.object === 'model') await provideModels(OBJECT_MODEL_IDS)
    const progress = { open() {}, report() {}, close: async () => {}, aborted: { value: false } }
    const t0 = performance.now()
    await useAutoMaskRun(progress).runAutoMask({ ...req, imageIds: images.images.map((i) => i.id) })
    await flushPersistence()
    return {
      settings: opts,
      masked: images.images.filter((i) => i.mask).length,
      seconds: (performance.now() - t0) / 1000,
    }
  },
  // Each photo's mask as a PNG (config `exportMasks`): [{ name, b64 }], null for none.
  async maskPngs() {
    const out = []
    for (const img of images.images) {
      const blob = img.mask?.blob
      if (!blob) {
        out.push({ name: img.name, b64: null })
        continue
      }
      const u8 = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
      out.push({ name: img.name, b64: btoa(s) })
    }
    return out
  },
  // A folder of per-image masks (config `hist.masks`), paired by name through
  // Masks ▸ Import folder: files = [{ url, name }].
  async importMasks({ files, existing }) {
    const t0 = performance.now()
    // The batch in parallel: fetched one by one, PUTI's 444 photos took 126 s of a 146 s
    // ingest that the app itself does in 20.
    const blobs = await Promise.all(files.map((f) => fetchRetry(f.url)))
    const objs = files.map((f, i) => new File([blobs[i]], f.name, { type: blobs[i].type, lastModified: 0 }))
    const { imported, failed, noSize, plan } = await images.importMaskFiles(objs, existing ? { existing } : {})
    return {
      seconds: (performance.now() - t0) / 1000,
      imported,
      failed,
      noSize,
      unmatched: plan.unmatched.length,
      imagesWithout: plan.imagesWithout,
      masked: images.images.filter((i) => i.mask).length,
    }
  },
  // Film scans (config `hist.fiducials`): the camera certificate on the one sensor and,
  // in mode 'provided', the per-image fiducial marks from the benchmark's CSV;
  // mode 'detect' runs the app's own detector (Detect Fiducials) instead and reports
  // how far its marks land from the provided ones. certificate = { focalMm, ppxMm,
  // ppyMm, marks: [{ id, xMm, yMm, slot }] }; provided = [{ imageName, slot, px, py }].
  // `frameMask` masks the film frame outside the corner fiducials (2 % inside them):
  // a raw scan without it matches its fiducials, frame edge and data strip across
  // every image (Casa Grande raw: 665/666 pairs accepted, 34/37 cameras, GCPs off).
  // In mode 'detect' it is the detector's own generateMasks.
  async setFiducials({ certificate, provided = [], mode = 'provided', positions = 'corners+sides', frameMask = true }) {
    const sensor = sensorsStore.sensors[0]
    if (!sensor) return { error: 'no sensor' }
    const cal = {
      ...emptyFiducialCalibration(certificate.focalMm),
      ppxMm: certificate.ppxMm ?? 0,
      ppyMm: certificate.ppyMm ?? 0,
      marks: certificate.marks.map(({ id, xMm, yMm }) => ({ id, xMm, yMm })),
      slotMap: Object.fromEntries(certificate.marks.map((m) => [m.slot, m.id])),
    }
    sensorsStore.setFiducialCalibration(sensor.id, cal)
    const byName = new Map(images.images.map((i) => [i.name, i]))
    const out = { mode, sensor: sensor.label, marks: cal.marks.length }
    if (mode === 'provided') {
      let n = 0
      for (const d of provided) {
        const img = byName.get(d.imageName)
        if (img) {
          images.setFiducialDetection(img.id, { slot: d.slot, px: d.px, py: d.py, source: 'import' })
          n++
        }
      }
      out.applied = n
      if (frameMask) {
        let masked = 0
        for (const img of images.images) {
          const d = Object.fromEntries(provided.filter((x) => x.imageName === img.name).map((x) => [x.slot, x]))
          const W = img.meta?.width,
            H = img.meta?.height
          if (!(W > 0 && H > 0) || !['corner-tl', 'corner-tr', 'corner-br', 'corner-bl'].every((k) => d[k])) continue
          const m = 0.02 * Math.max(W, H)
          const left = Math.max(d['corner-tl'].px, d['corner-bl'].px) + m,
            right = Math.min(d['corner-tr'].px, d['corner-br'].px) - m
          const top = Math.max(d['corner-tl'].py, d['corner-tr'].py) + m,
            bottom = Math.min(d['corner-bl'].py, d['corner-br'].py) - m
          const blob = await buildBorderMask(W, H, {
            left: Math.round(left),
            top: Math.round(top),
            right: Math.round(W - 1 - right),
            bottom: Math.round(H - 1 - bottom),
          })
          images.updateMask(img.id, blob, true)
          masked++
        }
        out.masked = masked
      }
      return out
    }
    const t0 = performance.now()
    // The machine budget, as the dialog passes it: it decides how many scans decode at once.
    const r = await images.detectFiducialsForSensor({
      sensor,
      settings: { ...FIDUCIAL_SPOT_DEFAULTS, positions, generateMasks: frameMask, overwrite: true },
      overwrite: true,
      memBudgetBytes: useComputeSettings().memBudgetBytes.value,
    })
    out.seconds = (performance.now() - t0) / 1000
    out.applied = r?.applied ?? null
    out.drafts = r?.drafts?.length ?? 0
    out.masked = images.images.filter((i) => i.mask).length
    // Against the provided marks: per-slot distance of the detector's mark (px).
    const ref = new Map(provided.map((d) => [`${d.imageName}|${d.slot}`, d]))
    const dist = [],
      missing = []
    for (const img of images.images) {
      const found = new Set()
      for (const det of img.fiducialDetections ?? []) {
        const q = ref.get(`${img.name}|${det.slot}`)
        if (q) {
          dist.push(Math.hypot(det.px - q.px, det.py - q.py))
          found.add(det.slot)
        }
      }
      for (const d of provided)
        if (d.imageName === img.name && !found.has(d.slot)) missing.push(`${img.name}:${d.slot}`)
    }
    dist.sort((a, b) => a - b)
    const q = (f) => (dist.length ? dist[Math.min(dist.length - 1, Math.floor(f * dist.length))] : null)
    Object.assign(out, {
      matched: dist.length,
      of: provided.length,
      medianPx: q(0.5),
      p90Px: q(0.9),
      maxPx: dist.at(-1) ?? null,
      over5px: dist.filter((v) => v > 5).length,
      missing: missing.length,
      missingSample: missing.slice(0, 8),
    })
    return out
  },

  // Reconstruct ▸ Find GCPs without the dialog (config stage `findgcps`): candidates
  // from the orthophoto against the reference raster named `reference` (band `band`, or
  // 'rgb' for the mean of bands 1–3; coarse look by `matcher`: auto, disk, superpoint, sift),
  // kept to the polygon layer named `stable`; heights from the reference DEM named
  // `dem` (declared `datum`, σ `demSigma`), then added as GCPs and the model
  // georeferenced. `holdout: 'tma'` marks the hist_sfm2 paper's withheld blocks as
  // checkpoints: 3 km cells (bx, by) of the project CRS with (3 bx + 2 by) mod 5 = 0.
  // `disablePoses` turns imported camera poses off first, so only this control places it.
  async findGcps({
    reference,
    band = 1,
    matcher = 'auto',
    limit = undefined,
    stable = null,
    dem,
    datum = 'ellipsoidal',
    demSigma = 5,
    refSigma = null,
    minConfidence = 0,
    holdout = null,
    disablePoses = true,
  } = {}) {
    const { useExternalStore } = await import('/src/stores/useExternalStore.js')
    const { findGcpCandidates } = await import('/src/composables/useFindGcps.js')
    const ext = useExternalStore()
    const byName = (n) => ext.rasters.find((r) => r.name === n || r.name.startsWith(n))
    const ref = byName(reference),
      refDem = byName(dem)
    if (!ref || !refDem) return { error: `reference ${reference} or DEM ${dem} not imported` }
    // A one-band image (a single Sentinel-2 band) imports as a DEM; read it as an
    // orthophoto, as the raster's kind menu does.
    if (ref.kind !== 'ortho') await ext.setRasterKind(ref.id, 'ortho')
    // A rerun on the same profile replaces the points an earlier run added (FG1…), so
    // the report scores this run's control only and no name collides.
    const stale = gcpsStore.gcps.filter((g) => /^FG\d+$/.test(g.name)).map((g) => g.id)
    for (const id of stale) gcpsStore.removeGcp(id)
    // The imported camera poses as a reference (for the TMA blocks, cameras.csv is
    // hist-sfm's Metashape solution, not survey data): a georeference from them,
    // fitted before they are turned off, places each candidate's own sparse point.
    // (An earlier run on this profile may have left them off: they go on for the fit.)
    for (const p of poses.poses) p.enabled = true
    const truth = poses.poses.length ? await recon.georeference() : null
    const truthFrame = truth?.method === 'poses' ? frameFromSimilarity(truth.sim, truth.crs) : null
    if (disablePoses) for (const p of poses.poses) p.enabled = false
    await ext.setRasterAccuracy(refDem.id, { verticalDatum: datum, verticalAccuracy: demSigma })
    if (refSigma) await ext.setRasterAccuracy(ref.id, { horizontalAccuracy: refSigma })
    const stableSet = stable ? useFootprintsStore().sets.find((s) => s.name === stable) : null
    const spec = learnedDetector(matcher === 'auto' ? 'disk' : matcher)
    if (spec) await provideModels([spec.modelId, spec.matcherModelId])
    const t0 = performance.now()
    const {
      candidates,
      result,
      area,
      stable: kept,
      matcher: used,
      prior,
      coverage,
    } = await findGcpCandidates({
      referenceId: ref.id,
      band,
      matcher,
      limit,
      demId: refDem.id,
      onLog: (m, level, ctx) => useLog().log(m, level, ctx),
      stableSetId: stableSet?.id ?? null,
    })
    const chosen = candidates.filter((c) => c.confidence >= minConfidence)
    let filled = 0
    for (const c of chosen) {
      const hit = await ext.sampleReferenceDem(c.x, c.y, { rasterId: refDem.id })
      if (!hit || !(hit.accuracy > 0)) continue
      Object.assign(c, { z: hit.z, accuracyZ: hit.accuracy, verticalDatum: hit.datum })
      filled++
    }
    const withZ = chosen.filter((c) => c.z != null)
    const withheld = (c) => (3 * Math.floor(c.x / 3000) + 2 * Math.floor(c.y / 3000)) % 5 === 0
    for (const c of withZ) c.role = holdout === 'tma' && withheld(c) ? 'check' : 'control'
    const added = await gcpsStore.addGcps(
      withZ.map((c, i) => ({ ...c, name: `FG${i + 1}` })),
      projects.currentCrs,
      {},
      { rememberDefaults: false },
    )
    const report = await window.bench.gcpReport()
    return {
      seconds: (performance.now() - t0) / 1000,
      searched: area.source,
      matcher: used,
      prior: prior && { source: prior.source, rotationDeg: prior.rotationDeg, scale: prior.scale, rms: prior.rms },
      coarse: result.coarse,
      found: candidates.map((c) => ({
        local: c.local,
        x: c.x,
        y: c.y,
        confidence: c.confidence,
        tile: c.tile,
        ...(c.widened ? { widened: true } : {}),
        ...(c.offStable ? { offStable: true } : {}),
      })),
      coverage,
      terrain: result.terrain ?? null,
      // Candidate − pose-georeferenced sparse point, in project units (metres here).
      vsPoses: truthFrame && candidateTruth(candidates, recon.mainSparseCloud.points, truthFrame, truth.rms),
      matches: result.matches.length,
      fineTiles: result.tiles.length,
      refined: !!result.refined,
      candidates: candidates.length,
      offStable: kept?.rejected ?? null,
      offStableKept: kept?.kept ?? null,
      chosen: chosen.length,
      heights: filled,
      added,
      replaced: stale.length,
      control: report.control,
      check: report.check,
      georef: report.georef,
      rows: report.rows,
    }
  },
  // Mount or unmount the Find GCPs dialog on this page (it has no app shell) with the
  // props PipelineModals gives it, for run-bench `ui:findgcps` to drive.
  openFindGcps(open) {
    findGcpsUi?.app.unmount()
    findGcpsUi?.host.remove()
    findGcpsUi = null
    if (!open) return
    const host = document.body.appendChild(document.createElement('div'))
    const app = createApp({
      render: () =>
        h(FindGcpsModal, {
          hasRelativeOrtho: !!recon.ortho,
          referenceOrthos: useExternalStore().orthoRasters,
          onClose: () => window.bench.openFindGcps(false),
        }),
    })
    app.use(pinia).mount(host)
    findGcpsUi = { app, host }
  },
  // Quality Report ▸ DEM vs reference DEM on the current DEM (config stage `demref`):
  // the reference raster named `dem`, limited to the polygon layer `stable`.
  // → the statistics and the co-registration.
  async demVsReference({ dem, stable = null } = {}) {
    const { useQualityReport } = await import('/src/composables/useQualityReport.js')
    const qr = useQualityReport()
    const ref = useExternalStore().rasters.find((r) => r.name === dem || r.name.startsWith(dem))
    if (!ref) return { error: `reference DEM ${dem} not imported` }
    const stableSet = stable ? useFootprintsStore().sets.find((s) => s.name === stable) : null
    const cmp = await qr.demReferenceComparison(ref.id, { stableSetId: stableSet?.id ?? null })
    const out = { stats: cmp?.stats ?? null, compared: cmp?.compared ?? 0, coreg: cmp?.coreg ?? null }
    // Each ground point: its coordinates and the fit's residual (triangulated − GCP).
    if (!recon.validGeoref) await recon.georeference()
    const rows = new Map((await recon.gcpAccuracyReport()).map((r) => [r.name, r]))
    out.gcps = gcpsStore.gcps
      .filter((g) => g.role !== 'marker')
      .map((g) => {
        const r = rows.get(g.name)
        return { name: g.name, role: g.role, x: g.x, y: g.y, z: g.z, dx: r?.dx, dy: r?.dy, dz: r?.dz }
      })
    return out
  },
  // Tools ▸ Products ▸ Co-register DEM… on the main DEM (config stage `coreg`): the
  // reference raster named `reference`, stable ground the polygon layer `stable`, the
  // steps as the dialog's settings over COREG_DEFAULTS (horizontal, scale, vertical,
  // tilt, applyTo). Applied to the DEM, the co-registered DEM is the main one after (what a
  // later `demref` compares and `exportDem` writes); to the georeference, a `dem`
  // stage after it builds in the moved one. → the result and where it went.
  async coregisterDem({ reference, stable = null, ...steps } = {}) {
    const ref = useExternalStore().rasters.find(
      (r) => r.kind === 'dem' && (r.name === reference || r.name.startsWith(reference)),
    )
    if (!ref) return { error: `reference DEM ${reference} not imported` }
    const stableSet = stable ? useFootprintsStore().sets.find((s) => s.name === stable) : null
    if (stable && !stableSet) return { error: `layer ${stable} not imported` }
    const t0 = performance.now()
    const { result, record } = await useDemCoregistration().run({
      demId: recon.dem?.id,
      referenceId: ref.id,
      stableSetId: stableSet?.id ?? null,
      ...COREG_DEFAULTS,
      ...steps,
    })
    return {
      seconds: (performance.now() - t0) / 1000,
      shift: result.shift,
      scale: result.scale,
      vertical: result.vertical,
      tilt: result.tilt,
      before: result.before,
      after: result.after,
      dem: record?.name ?? null,
      georefMove: recon.georef?.coregistered ? recon.coregistration.move : null,
    }
  },
  // Control and checkpoint residuals against the current georeference.
  async gcpReport() {
    if (!recon.validGeoref) await recon.georeference()
    const rows = await recon.gcpAccuracyReport()
    const rms = (rs, f) => (rs.length ? Math.sqrt(rs.reduce((a, r) => a + f(r), 0) / rs.length) : null)
    const ok = rows.filter((r) => r.dx != null)
    const by = (role) => ok.filter((r) => r.role === role)
    const sum = (rs) => ({
      n: rs.length,
      rmsH: rms(rs, (r) => r.dx * r.dx + r.dy * r.dy),
      rmsV: rms(rs, (r) => r.dz * r.dz),
      meanU: rs.length ? rs.reduce((a, r) => a + r.dz, 0) / rs.length : null,
    })
    return {
      georef: recon.validGeoref
        ? {
            method: recon.validGeoref.method,
            count: recon.validGeoref.count,
            rms: recon.validGeoref.rms,
            crs: recon.validGeoref.crs,
          }
        : null,
      control: sum(by('control')),
      check: sum(by('check')),
      untriangulated: rows.filter((r) => r.dx == null).map((r) => r.name),
      rows: ok.map(
        (r) =>
          `${r.name} ${r.role}: dE ${r.dx.toFixed(2)} dN ${r.dy.toFixed(2)} dU ${r.dz.toFixed(2)} m (${r.viewCount} views)`,
      ),
      // The same rows as data, with where each point is (its entered E/N/U) and, for a
      // control point, its residual when left out of the fit: to map where a block bends.
      table: ok.map((r) => {
        const g = gcpsStore.gcps.find((x) => x.id === r.gcpId)
        const f = (v) => (v == null ? null : +v.toFixed(3))
        return {
          name: r.name,
          role: r.role,
          x: g?.x ?? null,
          y: g?.y ?? null,
          z: g?.z ?? null,
          views: r.viewCount,
          dE: f(r.dx),
          dN: f(r.dy),
          dU: f(r.dz),
          normalized: f(r.normalized),
          looE: f(r.looDx),
          looN: f(r.looDy),
          looU: f(r.looDz),
          looNormalized: f(r.looNormalized),
        }
      }),
    }
  },
  // The DEM as a GeoTIFF (NaN → -9999), base64 in chunks for the runner. A DEM past one
  // plane (SAT-3) is its stored full-resolution COG (nodata NaN), read a chunk at a time.
  async demTiffSize() {
    if (!recon.dem) return 0
    if (recon.dem.cog) {
      demTiff = recon.dem.cog
      return demTiff.size
    }
    demTiff = await demToGeoTiff(recon.dem, { crs: crsTagInfo(recon.dem), nodata: -9999 })
    return demTiff.byteLength
  },
  async demTiffChunk(start, n) {
    const u8 =
      demTiff instanceof Blob
        ? new Uint8Array(await demTiff.slice(start, start + n).arrayBuffer())
        : demTiff.subarray(start, start + n)
    let s = ''
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
    return btoa(s)
  },

  setReference(r) {
    reference = r
    return { positions: Object.keys(r?.positions ?? {}).length, gcps: r?.gcps?.length ?? 0, leverArm: r?.leverArm }
  },

  // Tools ▸ Align: the computed dense cloud is moved by a known rigid transform, put
  // back by 3 point pairs (the same three points of the moved and the unmoved cloud, as a
  // user would click one feature in each), refined by ICP onto the imported reference,
  // then Distance to reference. Points keep their order through every edit, so the final
  // positions against the unmoved ones measure how well the transform was undone.
  async alignCheck({
    rotateDeg = [2, -1.5, 3],
    translateFrac = [0.05, -0.03, 0.02],
    pickNoiseFrac = 0.005,
    icp = {},
    distance = {},
    sample = 200_000,
  } = {}) {
    const { transformFromEuler, matrixFromTransform, fitPointPairs, rotationAngle } =
      await import('/src/core/products/rigidTransform.js')
    const { ICP_DEFAULTS, DISTANCE_DEFAULTS } = await import('/src/core/defaults.user.js')
    const ref = recon.clouds.find((c) => c.kind === 'dense' && c.imported)
    const src = recon.clouds.find((c) => c.kind === 'dense' && !c.imported && !c.derived)
    if (!ref || !src) throw new Error('alignCheck: needs an imported dense reference and a computed dense cloud')
    const n = src.count,
      P = src.pos
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity],
      c0 = [0, 0, 0]
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) {
        const v = P[i * 3 + k]
        lo[k] = Math.min(lo[k], v)
        hi[k] = Math.max(hi[k], v)
        c0[k] += v / n
      }
    const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
    const lines = (from) =>
      useLog()
        .entries.value.slice(from)
        .map((e) => e.message)
    const t0 = performance.now()
    const tf = transformFromEuler({ translate: translateFrac.map((f) => f * diag), rotateDeg, scale: 1, pivot: c0 })
    const moved = await recon.editClouds({
      mode: 'transform',
      sourceIds: [src.id],
      settings: { matrix: matrixFromTransform(tf) },
      name: 'moved',
    })
    // Three well-spread points: the extremes along x and y, and the one farthest from both.
    let ia = 0,
      ib = 0
    for (let i = 0; i < n; i++) {
      if (P[i * 3] < P[ia * 3]) ia = i
      if (P[i * 3] > P[ib * 3]) ib = i
    }
    const d2 = (i, j) =>
      (P[i * 3] - P[j * 3]) ** 2 + (P[i * 3 + 1] - P[j * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[j * 3 + 2]) ** 2
    let ic = 0,
      best = -1
    for (let i = 0; i < n; i += 97) {
      const v = Math.min(d2(i, ia), d2(i, ib))
      if (v > best) {
        best = v
        ic = i
      }
    }
    const at = (c, i) => [c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2]]
    // A click lands near the feature, not on it: a fixed offset of pickNoiseFrac × the
    // scene size per pair (alternating signs), so ICP has a real residual to remove.
    const noise = [
      [1, -1, 0.5],
      [-0.5, 1, -1],
      [1, 0.5, 1],
    ].map((v) => v.map((x) => x * pickNoiseFrac * diag))
    const fit = fitPointPairs(
      [ia, ib, ic].map((i, k) => ({ src: at(moved, i), dst: at(src, i).map((v, j) => v + noise[k][j]) })),
      { scale: false },
    )
    const paired = await recon.editClouds({
      mode: 'transform',
      sourceIds: [moved.id],
      settings: { matrix: matrixFromTransform(fit.transform) },
      name: 'paired',
    })
    const nIcp = useLog().entries.value.length
    const icpSettings = { ...ICP_DEFAULTS, ...icp }
    const aligned = await recon.editClouds({
      mode: 'icp',
      sourceIds: [paired.id, ref.id],
      settings: icpSettings,
      name: 'aligned',
    })
    const icpLog = lines(nIcp).filter((m) => m.startsWith('ICP'))
    const nDist = useLog().entries.value.length
    await recon.editClouds({
      mode: 'distance',
      sourceIds: [aligned.id, ref.id],
      settings: { ...DISTANCE_DEFAULTS, ...distance },
      name: 'distance',
    })
    const distLog = lines(nDist).filter((m) => m.startsWith('Distance'))
    // Residual of the whole round trip, per point (sampled).
    const step = Math.max(1, Math.floor(n / sample))
    function d2i(A, B, i) {
      return (A[i * 3] - B[i * 3]) ** 2 + (A[i * 3 + 1] - B[i * 3 + 1]) ** 2 + (A[i * 3 + 2] - B[i * 3 + 2]) ** 2
    }
    const residuals = (A) => {
      const r = []
      for (let i = 0; i < n; i += step) r.push(Math.sqrt(d2i(A, P, i)))
      return r.sort((a, b) => a - b)
    }
    const res = residuals(aligned.pos),
      resPaired = residuals(paired.pos)
    const pairRes = [ia, ib, ic].map((i) => Math.sqrt(d2i(paired.pos, P, i)))
    return {
      seconds: (performance.now() - t0) / 1000,
      srcPoints: n,
      refPoints: ref.count,
      diag,
      perturb: {
        pickNoise: pickNoiseFrac * diag,
        rotateDeg,
        rotationDeg: +((rotationAngle(tf.R) * 180) / Math.PI).toFixed(3),
        translate: translateFrac.map((f) => f * diag),
      },
      pairFit: {
        rms: fit.rms,
        rotationDeg: +((rotationAngle(fit.transform.R) * 180) / Math.PI).toFixed(3),
        residualAtPairs: pairRes,
      },
      afterPairs: { median: resPaired[resPaired.length >> 1], p95: resPaired[Math.floor(resPaired.length * 0.95)] },
      roundTrip: {
        median: res[res.length >> 1],
        p95: res[Math.floor(res.length * 0.95)],
        max: res[res.length - 1],
        relMedian: res[res.length >> 1] / diag,
      },
      icpSettings,
      icpLog,
      distLog,
    }
  },

  // Import ▸ Reference raster of the file on #bench-raster-file, as the import modal
  // does, then the background display conversion (flushPendingWork).
  // GCP ▸ Fill Z and Check Z against the imported reference DEM (useGcpEditing.js does
  // the same): Fill Z with overwrite, which refuses a DEM without a declared vertical
  // accuracy, then Check Z's residuals.
  async gcpZ() {
    const { useExternalStore } = await import('/src/stores/useExternalStore.js')
    const ext = useExternalStore()
    const g = useGcpsStore()
    const fill = await g.fillZFromReferenceDem(ext.sampleReferenceDem, { overwrite: true })
    const rows = await g.checkZAgainstReferenceDem(ext.sampleReferenceDem)
    const dz = rows.map((r) => r.dz).filter((v) => v != null)
    const mean = dz.reduce((a, v) => a + v, 0) / (dz.length || 1)
    const rms = Math.sqrt(dz.reduce((a, v) => a + v * v, 0) / (dz.length || 1))
    const sorted = [...dz].sort((a, b) => a - b)
    return {
      fill,
      checked: rows.length,
      withDz: dz.length,
      meanDz: mean,
      rmsDz: rms,
      medianDz: sorted[sorted.length >> 1] ?? null,
      maxAbsDz: Math.max(0, ...dz.map(Math.abs)),
    }
  },

  // `verticalDatum` / `verticalAccuracy` (m): declared on the imported raster, as its
  // Accuracy menu does (a GeoTIFF rarely says either; Copernicus is 'geoid:EGM2008').
  async importRasterFile({ verticalDatum, verticalAccuracy } = {}) {
    const { useExternalStore } = await import('/src/stores/useExternalStore.js')
    const ext = useExternalStore()
    const file = document.getElementById('bench-raster-file')?.files?.[0]
    if (!file) throw new Error('importRasterFile: no file on #bench-raster-file')
    const t0 = performance.now()
    const rec = await ext.importRaster(file)
    const t1 = performance.now()
    await ext.flushPendingWork()
    const t2 = performance.now()
    if (rec && (verticalDatum !== undefined || verticalAccuracy !== undefined))
      await ext.setRasterAccuracy(rec.id, { verticalDatum, verticalAccuracy })
    const meta = rec && ext.rasterById(rec.id)
    return {
      ok: !!rec,
      bytes: file.size,
      importSeconds: (t1 - t0) / 1000,
      conversionSeconds: (t2 - t1) / 1000,
      raster: meta
        ? {
            id: meta.id,
            name: meta.name,
            kind: meta.kind,
            width: meta.width,
            height: meta.height,
            crs: meta.crs ?? null,
            verticalDatum: meta.verticalDatum ?? null,
            verticalAccuracy: meta.verticalAccuracy ?? null,
            gpuReady: !!meta.gpuReady,
          }
        : null,
      projectCrs: projects.currentCrs,
    }
  },

  // Sample the (last) reference DEM at points given in the project CRS, as Quality Report
  // and the GCP Z fill do. `residentBefore`: whether its plane was in memory already.
  async rasterSample({ points = [] } = {}) {
    const { useExternalStore } = await import('/src/stores/useExternalStore.js')
    const ext = useExternalStore()
    const meta = ext.demRasters.at(-1)
    if (!meta) throw new Error('rasterSample: no reference DEM')
    const residentBefore = ext.sources.has(meta.id)
    const out = []
    const t0 = performance.now()
    for (const [x, y] of points) {
      const t = performance.now()
      const r = await ext.sampleReferenceDem(x, y, { rasterId: meta.id })
      out.push({
        x,
        y,
        rasterXY: ext.toRasterCoords(meta, x, y),
        z: r?.z ?? null,
        ms: Math.round(performance.now() - t),
      })
    }
    return {
      raster: meta.name,
      crs: meta.crs,
      projectCrs: projects.currentCrs,
      residentBefore,
      seconds: (performance.now() - t0) / 1000,
      samples: out,
    }
  },

  // Restyle the last reference raster with a different stretch (a full re-read).
  async rasterRestyle({ loPct = 5, hiPct = 95 } = {}) {
    const { useExternalStore } = await import('/src/stores/useExternalStore.js')
    const ext = useExternalStore()
    const meta = ext.rasters.at(-1)
    const t0 = performance.now()
    const ok = await ext.setRasterStyle(meta.id, { ...meta.style, loPct, hiPct })
    await ext.flushPendingWork()
    return { ok, seconds: (performance.now() - t0) / 1000 }
  },

  // Tools ▸ Mesh ▾ on the computed mesh, as TOOL-03 runs it: Clean (defaults) →
  // Decimate to 25 % → Smooth 10 → Clean with every hole closed → Area & volume.
  // Each step makes a named copy (export them with `cloudName`).
  // Tools ▸ Point Cloud ▾: Remove outliers and Estimate normals on the computed dense
  // cloud, as their dialogs send them, split over the pool and on one worker (`split`).
  // → per run { mode, split, seconds, points, normalsDiffer? }
  async cloudTools({ splits = [true, false] } = {}) {
    const { FILTER_CLOUD_DEFAULTS: F, NORMALS_DEFAULTS: N } = await import('/src/core/defaults.user.js')
    const src = recon.clouds.find((c) => c.kind === 'dense' && !c.imported && !c.derived)
    if (!src?.pos) throw new Error('cloudTools: no resident computed dense cloud')
    const out = []
    const results = {}
    for (const split of splits) {
      for (const mode of ['filter', 'normals']) {
        const settings =
          mode === 'filter'
            ? { methods: ['sor'], sor: { k: F.sorK, stdRatio: F.sorStdRatio }, split }
            : { k: N.k, orient: { kind: 'up' }, split }
        const t0 = performance.now()
        const c = await recon.editClouds({ mode, sourceIds: [src.id], settings, name: `${mode} ${split}` }, report)
        out.push({ mode, split, seconds: (performance.now() - t0) / 1000, points: c?.count ?? 0 })
        results[`${mode}-${split}`] = c
      }
    }
    // The split normals against one worker's: the share of points whose normal differs.
    const a = results['normals-true']?.nrm,
      b = results['normals-false']?.nrm
    if (a && b) {
      let differ = 0
      for (let i = 0; i < a.length; i += 3)
        if (Math.abs(a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2]) < 0.9999) differ++
      out.push({ normalsDiffer: differ / (a.length / 3) })
    }
    return { source: { name: src.name, points: src.count }, runs: out }
  },

  // Tools ▸ Point Cloud ▾ on the last streamed cloud (an `importfile:` LAS too large to
  // hold): Remove outliers and Classify ground with the dialogs' defaults, their tiles
  // over the pool and on one worker (`split`), and Align to Reference of it (`icp`).
  // → { runs: per run { mode, split, seconds, points, ground? }, icp }
  async streamedTools({ splits = [true, false], modes = ['filter', 'classify-ground', 'icp'] } = {}) {
    const { FILTER_CLOUD_DEFAULTS: F, GROUND_DEFAULTS: G } = await import('/src/core/defaults.user.js')
    const { isStreamed } = await import('/src/core/lod/streamed.js')
    const src = recon.clouds.findLast((c) => isStreamed(c) && !c.derived)
    if (!src) throw new Error('streamedTools: no streamed cloud (import a large LAS first)')
    // First (the quickest): Align to Reference with the streamed cloud as the source: moved by a known offset,
    // aligned back onto a resident crop of itself; the aligned cloud's box should sit
    // where the original's does (`residual`, per axis).
    let icp = null
    if (modes.includes('icp')) {
      const { ICP_DEFAULTS } = await import('/src/core/defaults.user.js')
      const b = src.lod.bounds
      const mid = [0, 1].map((k) => (b.min[k] + b.max[k]) / 2)
      const half = [0, 1].map((k) => (b.max[k] - b.min[k]) * 0.15)
      const crop = await recon.editClouds(
        {
          mode: 'crop',
          sourceIds: [src.id],
          settings: {
            min: [mid[0] - half[0], mid[1] - half[1], null],
            max: [mid[0] + half[0], mid[1] + half[1], null],
          },
          name: 'icp reference',
        },
        report,
      )
      const offset = [0.8, -0.5, 0.3]
      const moved = await recon.editClouds(
        {
          mode: 'transform',
          sourceIds: [src.id],
          settings: {
            transform: {
              scale: 1,
              R: [
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
              ],
              t: offset,
            },
          },
          name: 'moved',
        },
        report,
      )
      const t0 = performance.now()
      const aligned = await recon.editClouds(
        { mode: 'icp', sourceIds: [moved.id, crop.id], settings: { ...ICP_DEFAULTS, maxDistance: 2 }, name: 'aligned' },
        report,
      )
      icp = {
        cropPoints: crop?.count ?? 0,
        offset,
        seconds: (performance.now() - t0) / 1000,
        streamed: !aligned?.pos && !!aligned?.lod,
        points: aligned?.count ?? 0,
        residual: aligned?.lod ? [0, 1, 2].map((k) => aligned.lod.bounds.min[k] - b.min[k]) : null,
      }
    }
    const runs = []
    for (const split of splits) {
      for (const mode of modes.filter((m) => m !== 'icp')) {
        const settings =
          mode === 'filter'
            ? { methods: ['sor'], sor: { k: F.sorK, stdRatio: F.sorStdRatio }, split }
            : { ...G, frame: null, metresPerUnit: 1, unitLabel: 'm', cameras: [], split }
        const t0 = performance.now()
        const c = await recon.editClouds({ mode, sourceIds: [src.id], settings, name: `${mode} ${split}` }, report)
        runs.push({
          mode,
          split,
          seconds: (performance.now() - t0) / 1000,
          points: c?.count ?? 0,
          ...(mode === 'classify-ground' ? { ground: c?.lod?.stats?.classes?.[2] ?? null } : {}),
        })
        // One edit's octree at a time on disk.
        if (c) recon.clouds.splice(recon.clouds.indexOf(c), 1)
        src.visible = true
      }
    }
    return { source: { name: src.name, points: src.count }, runs, icp }
  },

  // `decimateOnly`: just Decimate with the defaults, split over the pool and on one
  // worker (`splits`), on the computed mesh or else the last imported one.
  async meshTools({ decimateOnly = false, splits = [true, false] } = {}) {
    const { CLEAN_MESH_DEFAULTS, SMOOTH_MESH_DEFAULTS, DECIMATE_MESH_DEFAULTS } =
      await import('/src/core/defaults.user.js')
    const { meshMeasure } = await import('/src/core/products/meshEdit.js')
    if (decimateOnly) {
      const m =
        recon.clouds.find((c) => c.kind === 'mesh' && !c.imported && !c.derived) ??
        recon.clouds.findLast((c) => c.kind === 'mesh' && !c.derived)
      if (!m) throw new Error('meshTools: no mesh')
      const runs = []
      for (const split of splits) {
        const t0 = performance.now()
        const out = await recon.editClouds(
          {
            mode: 'mesh-decimate',
            sourceIds: [m.id],
            settings: {
              targetRatio: DECIMATE_MESH_DEFAULTS.targetRatio,
              preserveBoundary: DECIMATE_MESH_DEFAULTS.preserveBoundary,
              split,
            },
            name: `decimated ${split}`,
          },
          report,
        )
        runs.push({
          split,
          seconds: (performance.now() - t0) / 1000,
          triangles: out?.count ?? 0,
          vertices: out?.nVerts,
        })
      }
      return { source: { name: m.name, triangles: m.count, vertices: m.nVerts }, runs }
    }
    const src = recon.clouds.find((c) => c.kind === 'mesh' && !c.imported && !c.derived)
    if (!src) throw new Error('meshTools: no computed mesh')
    const steps = []
    const run = async (label, mode, from, settings) => {
      const t0 = performance.now()
      const out = await recon.editClouds({ mode, sourceIds: [from.id], settings, name: label }, report)
      steps.push({
        label,
        mode,
        seconds: (performance.now() - t0) / 1000,
        triangles: out?.count ?? 0,
        vertices: out?.nVerts ?? null,
      })
      return out
    }
    const tris = src.count
    const cleaned = await run('TOOL03 cleaned', 'mesh-clean', src, { ...CLEAN_MESH_DEFAULTS })
    const decimated = await run('TOOL03 decimated', 'mesh-decimate', cleaned, {
      targetRatio: DECIMATE_MESH_DEFAULTS.targetRatio,
      preserveBoundary: DECIMATE_MESH_DEFAULTS.preserveBoundary,
    })
    await run('TOOL03 smoothed', 'mesh-smooth', decimated, { ...SMOOTH_MESH_DEFAULTS })
    const closed = await run('TOOL03 closed', 'mesh-clean', cleaned, { ...CLEAN_MESH_DEFAULTS, maxHoleEdges: 0 })
    const t0 = performance.now()
    const m = meshMeasure(closed)
    const measureSeconds = (performance.now() - t0) / 1000
    return {
      source: { name: src.name, triangles: tris, vertices: src.nVerts },
      steps,
      measure: { ...m, seconds: measureSeconds },
    }
  },

  // Georeferencing ▸ Georeference: the SfM → project-CRS similarity from GCPs, else the
  // camera positions (EXIF GNSS / imported poses).
  // `enablePoses`: turn the imported camera poses back on for the fit only, after a
  // recon with `posePriors: false` kept them out of bundle adjustment: a similarity
  // from the free block's camera centres to reference positions (a shape check).
  async georef({ enablePoses = false } = {}) {
    if (enablePoses) for (const p of poses.poses) p.enabled = true
    const t0 = performance.now()
    const g = await recon.georeference()
    return {
      seconds: (performance.now() - t0) / 1000,
      ok: !!g,
      crs: projects.currentCrs ?? null,
      method: g?.method ?? null,
      count: g?.count ?? 0,
      rms: g?.rms ?? null,
      scale: g?.scale ?? null,
    }
  },

  // Settings ▸ worker count, as the preference applies it: now if the pool is idle,
  // and stored, so a `reopen` after this stage starts with that pool in any case.
  async setPoolSize(n) {
    const c = await import('/src/workers/computeClient.js')
    if (n > 0) localStorage.setItem('websfm.compute.workerCount', String(n))
    else localStorage.removeItem('websfm.compute.workerCount')
    const ok = c.configureWorkerPoolSize(n)
    return { ok, poolSize: c.POOL_SIZE, max: c.MAX_POOL_SIZE }
  },

  // The project CRS changed as Project Settings does (useProjectLifecycle.js), without
  // its confirmation: GCPs, footprints and camera positions reprojected into it.
  async setCrs(crs) {
    const { ensureProjection } = await import('/src/core/crs.js')
    const from = projects.currentCrs || 'EPSG:4326'
    if (crs === from) return { crs, changed: false }
    await ensureProjection(crs).catch(() => {})
    await projects.setProjectCrs(projects.currentProjectId, crs, async (f, t) => {
      await gcpsStore.reprojectGcps(f, t)
      await useFootprintsStore().reprojectFootprints(f, t)
      await poses.reprojectPoses(f, t)
    })
    return { crs: projects.currentCrs, from, changed: true }
  },

  async start({ name = 'bench', sceneType = 'object', crs = undefined } = {}) {
    await projects.loadIndex()
    await projects.createProject(name, sceneType, crs)
    return projects.currentProjectId
  },

  // files: [{ url, name }] served by the runner from the dataset folder.
  async addImages(files) {
    const before = images.images.length
    // The batch in parallel: fetched one by one, PUTI's 444 photos took 126 s of a 146 s
    // ingest that the app itself does in 20.
    const blobs = await Promise.all(files.map((f) => fetchRetry(f.url)))
    const objs = files.map((f, i) => new File([blobs[i]], f.name, { type: blobs[i].type, lastModified: 0 }))
    await images.addImages(objs)
    await until(
      () => images.images.length >= before + objs.length && images.images.every((i) => i.meta || i.previewFailed),
    )
    return images.images.length
  },

  // Config `video`: the frames of one video, planned and extracted exactly as
  // Import ▸ Video does (the dialog's plan, then the importer's extraction), with
  // `settings` over VIDEO_IMPORT_DEFAULTS.
  async addVideo({ url, name, settings = {} }) {
    const blob = await fetchRetry(url)
    const file = new File([blob], name, { type: blob.type, lastModified: 0 })
    const s = { ...VIDEO_IMPORT_DEFAULTS, ...settings }
    const src = await openVideoSource(file)
    const info = { duration: src.duration, width: src.width, height: src.height, fps: src.fps }
    let times,
      plan = null
    const t0 = performance.now()
    try {
      if (s.mode === 'auto') {
        const { step, times: at } = analysisTimes(src.duration, src.fps)
        const samples = await analyzeVideo(src, at)
        const sel = selectKeyframes(samples, s)
        times = sel.times
        plan = {
          samples: samples.length,
          step,
          overlap: sel.overlap,
          blurry: sel.blurry,
          blurryKept: sel.blurryKept,
          gaps: sel.gaps,
          travel: Number(sel.travel.toFixed(3)),
          lost: samples.filter((x) => x.lost).length,
          fast: samples.filter((x) => x.fast).length,
        }
      } else {
        times = intervalTimes(src.duration, { every: s.every, unit: s.unit, fps: src.fps })
      }
    } finally {
      src.close()
    }
    const scanSeconds = (performance.now() - t0) / 1000
    log(
      `Bench video: ${name} ${info.width}×${info.height} ${info.duration.toFixed(1)} s ${info.fps ?? '?'} fps — ` +
        `${times.length} frame(s) planned (${s.mode}) in ${scanSeconds.toFixed(1)} s${plan ? ` ${JSON.stringify(plan)}` : ''}`,
      'info',
      'Import',
    )
    const t1 = performance.now()
    const r = await extractVideoFrames({
      file,
      times,
      duration: info.duration,
      fps: info.fps,
      settings: s,
      addImages: images.addImages,
    })
    await until(() => images.images.every((i) => i.meta || i.previewFailed))
    return {
      images: images.images.length,
      frames: r.added,
      ...info,
      plan,
      scanSeconds,
      extractSeconds: (performance.now() - t1) / 1000,
    }
  },

  // `run detect overwrite=true` with the config's settings, through the operation
  // registry: the app resolves the preset, the GPU and the memory budget as it does for a
  // workflow block. A key that is no Detect Features setting fails the stage.
  async detect({ preset = null, ...overrides } = {}) {
    const detector = overrides.detector ?? 'sift'
    const settings = { overwrite: true, ...(preset ? { preset } : {}), ...overrides }
    // The model in the cache first: the app would ask before downloading it.
    const spec = learnedDetector(detector)
    if (spec) await provideModels([spec.modelId])
    const t0 = performance.now()
    const run = await runOperation('run_detect', settings)
    const done = images.images.filter((i) => i.kpStatus === 'done')
    // Per-image keypoint counts by name, hashed: two runs' detections compare at a glance.
    let h = 2166136261
    for (const s of done.map((i) => `${i.name}:${i.kpCount}`).sort())
      for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
    // And their CONTENT: keypoint buffer and descriptor bytes per image, hashed by
    // 32-bit word — equal counts do not mean equal features (determinism, PAR-6).
    const hashWords = (ta) => {
      if (!ta) return null
      const w = new Uint32Array(ta.buffer, ta.byteOffset, ta.byteLength >> 2)
      let x = 2166136261
      for (let i = 0; i < w.length; i++) x = Math.imul(x ^ w[i], 16777619)
      return (x >>> 0).toString(16)
    }
    const featureDigest = {}
    for (const img of done) {
      const kps = await images.readKeypoints(img)
      const desc = await opfs.loadDescriptors(projects.currentProjectId, img.uuid)
      featureDigest[img.name] = `${hashWords(kps?.data)}/${hashWords(desc)}`
    }
    return {
      settings,
      console: run.console,
      seconds: (performance.now() - t0) / 1000,
      images: done.length,
      keypoints: done.reduce((s, i) => s + (i.kpCount ?? 0), 0),
      kpDigest: h.toString(16),
      kpPerImage: Object.fromEntries(done.map((i) => [i.name, i.kpCount])),
      featureDigest,
    }
  },

  // `fresh`: forget every matched pair first (the variants loop: a variant with another
  // pairing must not inherit the pairs of the one before).
  // `run match overwrite=true` with the config's settings, through the operation
  // registry, as `detect`. Pairing is the config's `strategy`, else the app's Auto (as the
  // dialog opens on: Preselect with camera positions …); a suite that compares runs pins it.
  // Keys `run match` does not take are `match.…` flags for this stage (setFlags:
  // `bridgeVerifier`, `bridgeRatioThreshold` …).
  async match({ preset = null, fresh = false, ...overrides } = {}) {
    if (fresh) matches.clear({ purge: true })
    const matchKeys = workflowSettingKeys('match-features')
    const input = {},
      flags = {}
    for (const [k, v] of Object.entries(overrides)) (matchKeys.has(k) ? input : flags)[k] = v
    const settings = { overwrite: true, ...(preset ? { preset } : {}), ...input }
    if (settings.matcher === 'lightglue') {
      await provideModels([lightGlueModelIdFor(images.images.find((i) => i.kpStatus === 'done')?.detector)])
    }
    if (settings.matcher === 'flexglue') await provideModels(flexGlueModelIds(settings.fgDepth ?? 'full'))
    const t0 = performance.now()
    const restoreFlags = setFlags('match', flags)
    let run
    try {
      run = await runOperation('run_match', settings)
    } finally {
      restoreFlags()
    }
    let accepted = 0,
      inliers = 0
    // Per pair "status:nMatches:weak", keyed by image NAMES (uuids differ between runs),
    // so two runs on the same detection can be diffed pair by pair (determinism).
    const nameOf = new Map(images.images.map((i) => [i.uuid, i.name]))
    const perPair = {}
    // Subset-gate sample counts of the pairs it skipped (the app no longer logs a line
    // per gated pair), for the gate's recall against a reference.
    const gateScores = {}
    // Ratio-test putatives of every pair the gate let through (rawCount), so two runs
    // that differ can say whether the putatives or only the verification moved.
    const rawPerPair = {}
    for (const [id, e] of matches.matchStore) {
      if (e.status === 'done' && !e.weak && (e.nMatches ?? 0) > 0) {
        accepted++
        inliers += e.inlierCount ?? e.nMatches
      }
      const key = id
        .split('--')
        .map((u) => nameOf.get(u) ?? u)
        .sort()
        .join('|')
      perPair[key] = `${e.status}:${e.nMatches ?? 0}:${e.weak ? 1 : 0}`
      if (e.gated) gateScores[key] = e.gateScore ?? 0
      else if (e.status === 'done') rawPerPair[key] = e.rawCount ?? 0
    }
    let h = 2166136261
    for (const k of Object.keys(perPair).sort())
      for (const c of k + perPair[k]) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
    // matchDigest: every match of every pair with matches (keypoint indices, in the
    // stored order, turned to name order) and its raw and inlier counts, so two runs
    // on the same detection can be held bit-identical, not just equal in counts.
    const withMatches = []
    for (const [id, e] of matches.matchStore) {
      if (!(e.nMatches > 0)) continue
      const [nA, nB] = id.split('--').map((u) => nameOf.get(u) ?? u)
      withMatches.push({ id, e, key: [nA, nB].sort().join('|'), swap: nA > nB })
    }
    withMatches.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
    let md = 2166136261
    const mix = (v) => {
      md = Math.imul(md ^ (v & 0xffff), 16777619) >>> 0
      md = Math.imul(md ^ (v >>> 16), 16777619) >>> 0
    }
    // fDigest: every pair's fundamental matrix, bit for bit (turned to name order), which
    // the match digest does not see: two runs with the same matches can still differ in
    // F, and Sparse Model's focal from pair geometry starts from it.
    let fd = 2166136261
    const fBits = new Uint32Array(2)
    const fView = new Float64Array(fBits.buffer)
    for (const { e, key, swap } of withMatches) {
      for (const c of key) fd = Math.imul(fd ^ c.charCodeAt(0), 16777619) >>> 0
      if (!e.F) continue
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 3; c++) {
          fView[0] = swap ? e.F[c][r] : e.F[r][c]
          fd = Math.imul(fd ^ fBits[0], 16777619) >>> 0
          fd = Math.imul(fd ^ fBits[1], 16777619) >>> 0
        }
    }
    for (const { id, e, key, swap } of withMatches) {
      for (const c of key) mix(c.charCodeAt(0))
      mix(e.rawCount ?? 0)
      mix(e.inlierCount ?? 0)
      const m = await matches.readPairMatches(id)
      for (let i = 0; i + 1 < (m?.length ?? 0); i += 2) {
        mix(swap ? m[i + 1] : m[i])
        mix(swap ? m[i] : m[i + 1])
      }
    }
    return {
      settings: { ...settings, ...flags },
      console: run.console,
      seconds: (performance.now() - t0) / 1000,
      pairs: matches.matchStore.size,
      accepted,
      inliers,
      pairDigest: h.toString(16),
      matchDigest: md.toString(16),
      fDigest: fd.toString(16),
      perPair,
      rawPerPair,
      gateScores,
      // Detect gaps again at full size (stores/matching/matchAll.js redetectGaps), if it ran.
      gapRedetect: matches.matchRun?.gapRedetect ?? null,
    }
  },

  // posePriors: false disables every camera pose (incl. the EXIF GNSS the app imports
  // automatically) for this run, so the solve is pure SfM and positionCheck below is an
  // independent accuracy measurement. The default keeps the app's behaviour.
  // leverArm: true sets the reference GNSS antenna offset on every sensor, so the
  // camera priors are treated as antenna positions (sensor.gnssLeverArm); false clears it.
  // sensor: { focal, cx, cy, k1, …, distortionModel } is assigned to every sensor for
  // this run (sensor-table units: focal + focalUnit, absolute pixel-centre cx/cy, OpenCV
  // p1/p2). A run without it restores the fields to what the EXIF grouping produced.
  armSfmCapture() {
    sfmCaptureArmed = true
    sfmCapture = null
  },
  sfmCaptureBytes() {
    return sfmCapture?.size ?? 0
  },
  // Starts a download of the captured input; the runner saves it. Returns its size.
  downloadSfmCapture(name) {
    if (!sfmCapture) return 0
    const a = document.createElement('a')
    a.href = URL.createObjectURL(sfmCapture)
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    const n = sfmCapture.size
    sfmCapture = null
    return n
  },

  // priorShift: [dx, dy, dz] (project units) added to every camera position and
  // priorNoise: [σx, σy, σz] (project units) of seeded Gaussian noise added to each camera
  // position (consumer GNSS from RTK positions: errors that differ from photo to photo);
  // priorSigma (m, or [x, y, z]) as every position's accuracy, for this run only (drone GPS from RTK
  // positions: a height bias and metre σ); the positions are restored after it, and
  // appCameraCheck scores the camera centres through the app's georeference against them.
  // gcpSigma (m) as every GCP's accuracy and gcpMarkSigma (px) as every GCP mark's, for
  // this run only (how hard the GCPs pull in the anchored adjustment); restored after it.
  async reconstruct({
    preset = null,
    posePriors = true,
    leverArm = false,
    sensor = null,
    exportPoints = false,
    priorShift = null,
    priorNoise = null,
    priorSigma = null,
    priorDatum = null,
    gcpSigma = null,
    gcpMarkSigma = null,
    demCheck = null,
    sensorKind = null,
    demHold = null,
    ...overrides
  } = {}) {
    // The Sparse Model dialog's settings go to `run sparse` through the operation registry;
    // the other keys are flags (setFlags). The parameters above are the experiment: what
    // the project holds for this run (positions, lever arm, sensor, accuracies), not settings.
    const input = { ...(preset ? { preset } : {}) }
    const flags = {}
    const sparseKeys = workflowSettingKeys('reconstruct')
    for (const [k, v] of Object.entries(overrides)) (sparseKeys.has(k) ? input : flags)[k] = v
    // Georeference ▸ Hold to a reference DEM is a dialog of its own, not an operation: with
    // `demHold` the stage runs the store as that dialog does.
    const settings = demHold
      ? { ...withPreset(RECONSTRUCT_DEFAULTS, RECONSTRUCT_PRESETS, preset), ...overrides, demHold }
      : { ...input, ...flags }
    // `sensorKind: 'film' | 'digital'`: answer the "these look like scanned film" question
    // (core/sensors/filmGuess.js) for every sensor, as the button in Sensors does; the log
    // says what the guess saw first.
    if (sensorKind) {
      const { filmScanGuess } = await import('/src/core/sensors/filmGuess.js')
      const { useImagesStore } = await import('/src/stores/useImagesStore.js')
      const guess = filmScanGuess({ sensors: sensorsStore.sensors, images: useImagesStore().images })
      console.log(
        `== filmGuess: ${guess ? `${guess.images} images in ${guess.sensorIds.length} sensors, signs ${guess.signs.join(', ')}` : 'none'}`,
      )
      sensorsStore.setSensorsKind(
        sensorsStore.sensors.map((x) => x.id),
        sensorKind,
      )
    }
    // `demHold: { referenceId: 'last', sigma }`: Georeference ▸ Hold to a reference DEM,
    // with the raster an `importraster:<tag>` stage brought in last. Without `sigma`, the
    // dialog's: the raster's declared vertical accuracy, else DEM_HOLD_DEFAULTS.sigma.
    if (settings.demHold) {
      const { useExternalStore } = await import('/src/stores/useExternalStore.js')
      const ext = useExternalStore()
      const rasters = ext.rasters ?? []
      const id =
        settings.demHold.referenceId === 'last' ? rasters[rasters.length - 1]?.id : settings.demHold.referenceId
      if (!id) throw new Error("reconstruct: demHold.referenceId 'last' but no raster imported")
      const { DEM_HOLD_DEFAULTS } = await import('/src/core/defaults.user.js')
      const declared = ext.rasterById(id)?.verticalAccuracy
      // `stable`: a polygon layer by name (a `layers` stage brought it in).
      const stable = settings.demHold.stable
        ? useFootprintsStore().sets.find((l) => l.name === settings.demHold.stable)
        : null
      if (settings.demHold.stable && !stable) throw new Error(`reconstruct: no layer "${settings.demHold.stable}"`)
      settings.demHold = {
        ...settings.demHold,
        ...(stable ? { stableSetId: stable.id } : {}),
        referenceId: id,
        sigma: settings.demHold.sigma ?? (declared > 0 ? declared : DEM_HOLD_DEFAULTS.sigma),
      }
    }
    for (const p of poses.poses) p.enabled = posePriors
    const arm = leverArm && reference?.leverArm ? [...reference.leverArm] : null
    for (const s of sensorsStore.sensors) s.gnssLeverArm = arm
    for (const s of sensorsStore.sensors) {
      const base = (sensorBase[s.id] ??= Object.fromEntries(SENSOR_OVERRIDE_FIELDS.map((k) => [k, s[k]])))
      Object.assign(s, base, sensor ?? {})
    }
    const priors = poses.poses.filter((p) => p.enabled !== false).length
    // Which positions the solve holds to, by where they came from: the photos' EXIF, or an
    // imported file (the config's reference cameras through importReferencePoses).
    const priorSources = {}
    for (const p of poses.poses)
      if (p.enabled !== false) priorSources[p.source ?? 'imported'] = (priorSources[p.source ?? 'imported'] ?? 0) + 1
    const t0 = performance.now()
    const truePoses = poses.poses.map((p) => ({
      p,
      x: p.x,
      y: p.y,
      z: p.z,
      a: [p.accuracyX, p.accuracyY, p.accuracyZ],
      datum: p.verticalDatum,
    }))
    const tamper = !!(priorShift || priorNoise || priorSigma || priorDatum)
    const gcpSaved =
      gcpSigma || gcpMarkSigma
        ? gcpsStore.gcps.map((g) => ({
            g,
            a: [g.accuracyX, g.accuracyY, g.accuracyZ],
            o: (g.observations ?? []).map((o) => [o, o.accuracyX, o.accuracyY]),
          }))
        : []
    for (const { g, o } of gcpSaved) {
      if (gcpSigma) Object.assign(g, { accuracyX: gcpSigma, accuracyY: gcpSigma, accuracyZ: gcpSigma })
      if (gcpMarkSigma) for (const [obs] of o) Object.assign(obs, { accuracyX: gcpMarkSigma, accuracyY: gcpMarkSigma })
    }
    if (tamper)
      for (const t of truePoses) {
        if (priorShift) Object.assign(t.p, { x: t.x + priorShift[0], y: t.y + priorShift[1], z: t.z + priorShift[2] })
        if (priorNoise) {
          const n = gaussians(`${t.p.imageName ?? t.p.id}`)
          Object.assign(t.p, {
            x: t.p.x + n[0] * priorNoise[0],
            y: t.p.y + n[1] * priorNoise[1],
            z: t.p.z + n[2] * priorNoise[2],
          })
        }
        if (priorSigma) {
          const [sx, sy, sz] = Array.isArray(priorSigma) ? priorSigma : [priorSigma, priorSigma, priorSigma]
          Object.assign(t.p, { accuracyX: sx, accuracyY: sy, accuracyZ: sz })
        }
        if (priorDatum) t.p.verticalDatum = priorDatum
      }
    let appCameraCheck,
      consoleLine,
      demCheckResult = null
    try {
      let run = null
      if (settings.demHold) await recon.reconstruct(settings, report)
      else {
        const restoreFlags = setFlags('sfm', flags)
        try {
          run = await runOperation('run_sparse', input)
        } finally {
          restoreFlags()
        }
      }
      consoleLine = run?.console ?? null
      // Camera centres through the app's georeference (pose fit, GCP fit or DEM-held
      // frame), fitted while the run's positions are in place, against the true ones.
      appCameraCheck = await appCameraCheckOf(recon.mainSparseCloud, truePoses)
      if (demCheck) demCheckResult = await demCheckOf(recon.mainSparseCloud, demCheck)
    } finally {
      for (const { g, a, o } of gcpSaved) {
        Object.assign(g, { accuracyX: a[0], accuracyY: a[1], accuracyZ: a[2] })
        for (const [obs, ax, ay] of o) Object.assign(obs, { accuracyX: ax, accuracyY: ay })
      }
      if (tamper)
        for (const t of truePoses)
          Object.assign(t.p, {
            x: t.x,
            y: t.y,
            z: t.z,
            accuracyX: t.a[0],
            accuracyY: t.a[1],
            accuracyZ: t.a[2],
            verticalDatum: t.datum,
          })
    }
    const cloud = recon.mainSparseCloud
    const points = cloud?.points ?? null
    let ge3 = 0,
      obs = 0
    for (let i = 0; i < (points?.length ?? 0); i++) {
      const n = points.viewCount(i)
      obs += n
      if (n >= 3) ge3++
    }
    const s = recon.summary
    const pc = positionCheckOf(cloud)
    lastPositionCheck = pc
    const checkpointCheck =
      pc && reference?.gcps ? await checkpoints(cloud, pc).catch((e) => ({ error: String(e?.stack ?? e) })) : null
    const checkpointOffsets = {}
    if (pc && reference?.gcps) {
      for (const off of reference.markOffsetsPx ?? []) {
        const r = await checkpoints(cloud, pc, off).catch((e) => ({ error: String(e?.stack ?? e) }))
        checkpointOffsets[off] = r.error
          ? r
          : { rmsH: r.rmsH, rmsV: r.rmsV, meanE: r.meanE, meanN: r.meanN, meanU: r.meanU }
      }
    }
    // The ≥3-view points in the positionCheck ENU frame, for a node-side comparison
    // with a reference surface (scripts/bench/score/lidar.mjs); centimetre-rounded.
    const pointsEnu =
      pc && exportPoints
        ? Array.from(
            points.indicesWhere((i) => points.viewCount(i) >= 3),
            (i) => applySimilarity(pc.sim, points.xyz(i)).map((v) => Math.round(v * 100) / 100),
          )
        : null
    const nameOf = new Map(images.images.map((i) => [i.uuid, i.name]))
    const r4 = (v) => (v == null ? null : Math.round(v * 1e4) / 1e4)
    // Projects with GCPs (historical blocks): control + checkpoint residuals in the CRS.
    const gcpResiduals =
      gcpsStore.gcps.length && cloud?.cameras?.size
        ? await window.bench.gcpReport().catch((e) => ({ error: String(e?.stack ?? e) }))
        : null
    const positionCheck = pc && {
      count: pc.count,
      scale: r4(pc.scale),
      rms3d: r4(pc.rms3d),
      rmsH: r4(pc.rmsH),
      rmsV: r4(pc.rmsV),
      medianH: r4(pc.medianH),
      p95H: r4(pc.p95H),
      maxH: r4(pc.maxH),
      medianV: r4(pc.medianV),
      p95V: r4(pc.p95V),
      maxV: r4(pc.maxV),
      worst: pc.worst.map((w) => `${nameOf.get(w.uuid) ?? w.uuid} ${w.m.toFixed(3)}m`),
    }
    return {
      settings,
      console: consoleLine,
      seconds: (performance.now() - t0) / 1000,
      cameras: cloud?.cameras?.size ?? 0,
      images: images.images.length,
      points: points?.length ?? 0,
      pointsGe3: ge3,
      observations: obs,
      reprojection: s?.reprojection ?? s?.finalReprojection ?? null,
      // BA linear-solver totals + stage wall clock: the PCG-vs-Cholesky comparison
      // (TODO ▸ MEM ▸ PCG) reads these; set recon.baSolver per variant to compare.
      baSolver: s?.baSolver ?? null,
      timings: s?.timings ?? null,
      // Photos registered near the correspondence floor (the regression gate's warning).
      registrationMargin: s?.registrationMargin ?? null,
      // The held solve's a posteriori precision and control check (core/sfm/controlTest.js
      // precisionSummary), its per-camera σ left out: σ0 per observation group answers
      // whether the declared accuracies (marks, GCPs, positions) fit the block.
      precision: s?.precision ? { ...s.precision, cameras: undefined } : null,
      positionCheck,
      appCameraCheck,
      demCheck: demCheckResult,
      checkpointCheck,
      checkpointOffsets,
      gcpResiduals,
      posePriors: priors,
      positionsInSolve: positionsLabel(priorSources),
      leverArm: arm,
      sensor,
      pointsEnu,
      enuOrigin: pc?.origin ?? null,
      // The posed cameras (pinhole frame), so accuracy can be re-analysed without a rerun.
      model: cloud?.cameras
        ? Object.fromEntries([...cloud.cameras].map(([u, c]) => [nameOf.get(u) ?? u, { R: c.R, t: c.t, K: c.K }]))
        : null,
    }
  },
}
// The positions a solve held to, in the bench tables' words: 'EXIF', 'reference file',
// both with their counts, or 'none' (scripts/bench/suites/scoreboard.mjs ▸ positions).
function positionsLabel(sources) {
  const words = { exif: 'EXIF', imported: 'reference file' }
  const parts = Object.entries(sources).filter(([, n]) => n > 0)
  if (!parts.length) return 'none'
  if (parts.length === 1) return words[parts[0][0]] ?? parts[0][0]
  return parts.map(([k, n]) => `${words[k] ?? k} ${n}`).join(' + ')
}

document.getElementById('status').textContent = 'ready'
window.benchReady = true
