// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Typed client for the compute worker (compute.worker.js). Exposes drop-in
// async replacements for the old main-thread wasm wrappers — same signatures and
// return shapes — so the stores only had to swap their import. The heavy work now
// runs off the main thread, keeping the UI responsive during detect/match runs.
//
// A worker pool is provisioned (each call to the least busy worker). `matchAll` now dispatches
// up to POOL_SIZE pairs concurrently (the match store is concurrency-safe — it
// mutates in place + triggerRefs rather than swapping the whole Map). The big
// single-call ops (reconstruct/dense/products) still use one worker at a time.

import { prefGet } from '../utils/localPrefs.js'
import { isLearnedDetector } from '../core/features/learnedDetectors.js'
import { transferList as postableTransfer } from '../core/bigArray.js'
import { userError } from '../core/i18n/msg.js'

// One worker per core (minus one for the UI thread), capped so we don't spawn a
// pile of workers that each load their own wasm copy on first use.
export const MAX_POOL_SIZE = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))
const storedPoolSize = typeof localStorage === 'undefined' ? 0 : Number(prefGet('websfm.compute.workerCount'))
export let POOL_SIZE =
  storedPoolSize > 0 ? Math.max(1, Math.min(MAX_POOL_SIZE, Math.round(storedPoolSize))) : MAX_POOL_SIZE

let workers = null
// Workers whose script loaded, or that have answered at least once (a later error is a
// crash, not a load failure).
const answered = new WeakSet()
let rr = 0
let nextId = 1
const pending = new Map()

function handleMessage(e) {
  const { id, ok, result, error, ev, args, fatal, messageError, ready } = e.data
  // The worker's script loaded (compute.worker.js): a later error is a crash in a job or
  // in one of its threads, even before the worker answers its first job.
  if (ready) return void answered.add(e.target)
  // The worker could not read a message it was sent (worker-side onmessageerror): which
  // job is unknown, so every job on that worker fails rather than wait forever.
  if (messageError) return failWorkerJobs(e.target, new Error('a compute worker could not read its job'))
  const entry = pending.get(id)
  if (!entry) return
  answered.add(entry.worker)
  const slot = workers?.indexOf(entry.worker) ?? -1
  if (slot >= 0) startFailures[slot] = 0
  // Intermediate streaming event (e.g. reconstruct log/progress) — not terminal.
  if (ev) {
    entry.onEvent?.(ev, args)
    return
  }
  pending.delete(id)
  entry.onTiming?.({
    postMessageMs: entry.postMessageMs,
    workerMs: e.data.workerMs ?? 0,
    roundTripMs: performance.now() - entry.started,
  })
  if (ok) entry.resolve(result)
  else entry.reject(e.data.errorMsg ? userError(e.data.errorMsg) : new Error(error))
  if (fatal) retireWorker(entry.worker, error)
}

// A worker whose WebAssembly trapped: its other jobs fail with the same cause, and a
// fresh worker takes its slot, so no later call runs on the broken instance.
function retireWorker(w, error) {
  const err = crashError(`${error} (a compute worker failed and was restarted)`)
  for (const [id, entry] of pending) {
    if (entry.worker !== w) continue
    pending.delete(id)
    entry.reject(err)
  }
  const index = workers?.indexOf(w) ?? -1
  w.terminate()
  if (index >= 0) workers[index] = spawn(index)
}

// The error of a job whose worker crashed (its WebAssembly trapped, or the worker itself
// failed: a trap in one of its threads ends up here), not one the job itself reported. A
// run may continue on a fresh worker after it (depthRun.js); `isWorkerCrash` tells.
function crashError(message) {
  const err = new Error(message)
  err.workerCrashed = true
  return err
}
export const isWorkerCrash = (err) => err?.workerCrashed === true

function failWorkerJobs(w, err) {
  for (const [id, entry] of pending) {
    if (entry.worker !== w) continue
    pending.delete(id)
    entry.reject(err)
  }
}

// Worker-level errors per slot since its last answered job. A slot whose worker errors
// is left empty and respawned on its next call (not at once: a worker that cannot load
// would respawn in a loop); after MAX_START_FAILURES in a row, calls to it fail with
// the cause instead.
const MAX_START_FAILURES = 3
const startFailures = []
const lastFailure = []
// Listeners for a worker that failed to load at all (useAppUpdate.js: a tab whose
// version's worker file is gone from the server must reload).
const workerLoadListeners = new Set()
export function onWorkerLoadError(fn) {
  workerLoadListeners.add(fn)
  return () => workerLoadListeners.delete(fn)
}

function spawn(index) {
  const w = new Worker(new URL('./compute.worker.js', import.meta.url), {
    type: 'module',
    name: 'compute',
  })
  w.onmessage = handleMessage
  w.onerror = (e) => {
    // A worker-level error has no request id. Pending entries retain their worker,
    // so only jobs on this failed slot are rejected; healthy slots keep running.
    const message = e.message || 'compute worker error'
    failWorkerJobs(w, crashError(message))
    // An error before the worker ever answered is a load failure (its script is gone or
    // not JavaScript), not a crash in a job.
    if (!answered.has(w)) for (const fn of workerLoadListeners) fn(message)
    if (workers?.[index] === w) {
      w.terminate()
      workers[index] = null
      startFailures[index] = (startFailures[index] ?? 0) + 1
      lastFailure[index] = message
    }
  }
  // A reply that could not be deserialized: its job is unknown, fail the worker's jobs.
  w.onmessageerror = () => failWorkerJobs(w, new Error('a reply from a compute worker could not be read'))
  return w
}

function getPool() {
  if (!workers) workers = Array.from({ length: POOL_SIZE }, (_, index) => spawn(index))
  return workers
}

// The worker in `slot`, respawned if an error left it empty.
function workerAt(pool, slot) {
  if (pool[slot]) return pool[slot]
  if ((startFailures[slot] ?? 0) >= MAX_START_FAILURES)
    throw new Error(`compute worker ${slot} failed ${MAX_START_FAILURES} times in a row (${lastFailure[slot]})`)
  return (pool[slot] = spawn(slot))
}

// A rejection a Cancel caused, not a failure: its name is 'AbortError' (isAbort), so a
// run's catch logs a cancel, not an error.
export const abortError = (reason) => Object.assign(new Error(reason), { name: 'AbortError' })
export const isAbort = (err) => err?.name === 'AbortError'

// Work the app starts on its own while the user works (photo ingest, pyramids, masks,
// raster previews and windows, segmentation embeddings): a Cancel of a run leaves the
// workers doing only this alone (cancelRun), with their caches and sessions.
const BACKGROUND_OPS = new Set([
  'transcodeTiff',
  'buildPyramid',
  'maskFromFile',
  'maskPaintLayer',
  'maskCompose',
  'restyleRasterPreview',
  'readRasterWindow',
  'readDemWindow',
  'prepareRasterCog',
  'segmentEncode',
  'segmentDecode',
  'segmentForget',
])
// `background: true` on a call says the same of one job whose operation runs in the
// foreground too: the octree of a new cloud is built beside whatever the user does.

// Hard-cancel: terminate every worker and reject all in-flight requests. The
// pool respawns lazily on the next call. For a reset of everything (a project switch);
// a run's Cancel is cancelRun.
export function terminateAll(reason = 'cancelled') {
  const oldWorkers = workers
  workers = null
  // A fresh pool: the slots' start failures are forgotten too.
  startFailures.length = 0
  if (oldWorkers) for (const w of oldWorkers) w?.terminate()
  for (const [id, entry] of pending) {
    pending.delete(id)
    entry.reject(abortError(reason))
  }
}

// Cancel the running operation: terminate the workers that hold a job of it (any job not
// in BACKGROUND_OPS), reject every job on them, and give their slots fresh workers. A
// worker busy only with background work, or idle, keeps running with its state (the GPU
// descriptor cache, ORT sessions, segmentation embeddings). → the number of slots reset.
export function cancelRun(reason = 'cancelled') {
  if (!workers) return 0
  const hit = new Set()
  for (const entry of pending.values()) if (!entry.background) hit.add(entry.worker)
  for (const [id, entry] of pending) {
    if (!hit.has(entry.worker)) continue
    pending.delete(id)
    entry.reject(abortError(reason))
  }
  workers = workers.map((w, i) => {
    if (!hit.has(w)) return w
    w.terminate()
    return spawn(i)
  })
  return hit.size
}

// The Cancel button of a run (usePipeline). A run spends stretches between worker jobs,
// reading files or assembling the next job, and a Cancel there ends no job: the run went on
// and finished as if never cancelled. So a Cancel that ended no job of the run refuses the
// run's next job, as a cancel (AbortError), and the run stops there by the same path as a
// job the Cancel ended. Once: the run's clean-up after it (reloading the saved model) may
// use the workers. Internal calls of cancelRun (ending a failed run's other jobs) never
// set it, and nor does a Cancel after the run passed its point of no return (commitRun).
let pendingCancel = null
let committed = false
// The run's own cancel token, for the stretches of its work on this thread: a store run
// checks it between files it reads and before it applies a result (throwIfCancelled),
// or hands the signal to what takes one, so a Cancel stops it there rather than at its
// next worker job. One per run: resetRun makes a fresh one.
let runController = new AbortController()
/** A run begins or ends: no Cancel pending, not committed, a fresh cancel token. */
export function resetRun() {
  pendingCancel = null
  committed = false
  if (runController.signal.aborted) runController = new AbortController()
}
/** The run is applying its result: a Cancel now would leave it half applied. */
export function commitRun() {
  committed = true
  pendingCancel = null
}
export const runCommitted = () => committed
/** The running run's AbortSignal: aborted by its Cancel, with an AbortError as reason. */
export const runSignal = () => runController.signal
/**
 * A store run's checkpoint: throws the Cancel (an AbortError, which its catch logs as
 * cancelled) when the user pressed it and the run has not committed; else nothing.
 */
export function throwIfCancelled() {
  if (runController.signal.aborted && !committed) throw runController.signal.reason
}
/** The user's Cancel: end the run's jobs, or refuse its next one. → slots reset. */
export function stopRun(reason = 'cancelled') {
  const hit = cancelRun(reason)
  if (!committed) {
    runController.abort(abortError(reason))
    if (!hit) pendingCancel = reason
  }
  return hit
}

// Drop an idle pool so its workers' memory is returned before a run that needs a lot
// of it. All of a tab's workers draw ArrayBuffers from one per-tab pool (memBudget.js
// TAB_BUFFER_POOL_BYTES), and garbage in an idle worker is never collected, because only
// a worker that allocates runs its GC: the depth filter's caches stayed charged to the
// pool through all of fusion. The pool respawns on the next call. Returns false (and
// does nothing) while any job is pending.
//
// `keep`: pool slots to leave as they are (a worker that holds a run's state for a later
// call, as Build Mesh's worker 0 holds the prepared cloud for the join); every other slot
// gets a fresh worker. Then only jobs on the replaced slots block it.
export function releaseIdleWorkers({ keep = [] } = {}) {
  if (!keep.length) {
    if (pending.size) return false
    const oldWorkers = workers
    workers = null
    if (oldWorkers) for (const w of oldWorkers) w?.terminate()
    rr = 0
    return true
  }
  if (!workers) return true
  const kept = new Set(keep)
  const replaced = new Set(workers.filter((_, i) => !kept.has(i)))
  for (const entry of pending.values()) if (replaced.has(entry.worker)) return false
  workers = workers.map((w, i) => {
    if (kept.has(i)) return w
    w?.terminate()
    return spawn(i)
  })
  return true
}

// A fresh worker in one pool slot, when no job is pending on it (false otherwise). For a
// run whose solves leave a wasm heap at its high-water mark: a heap reused for the next
// solve grows past what that solve needs (Build Mesh's tiles), a fresh one does not.
export function recycleWorker(index) {
  if (!workers?.[index]) return true
  const w = workers[index]
  for (const entry of pending.values()) if (entry.worker === w) return false
  w.terminate()
  workers[index] = spawn(index)
  return true
}

// Reconfigure only while idle: killing a pool with active jobs would turn a
// harmless preference change into a cancelled reconstruction. Returns false
// when a run is active; the persisted choice still takes effect after reload.
export function configureWorkerPoolSize(value) {
  const requested = Number(value)
  const next = requested > 0 ? Math.max(1, Math.min(MAX_POOL_SIZE, Math.round(requested))) : MAX_POOL_SIZE
  if (next === POOL_SIZE) return true
  if (pending.size) return false
  const oldWorkers = workers
  workers = null
  if (oldWorkers) for (const worker of oldWorkers) worker?.terminate()
  rr = 0
  POOL_SIZE = next
  return true
}

// The pool slot for an unpinned call: the worker with the fewest calls in flight, the
// first such from the round-robin position on (so an idle pool still takes turns),
// skipping `avoid` when any other worker is there. Round-robin alone sent a call to a
// worker still busy with a long one while another stood idle: quarry's 1,909 CPU match
// pairs kept the pool's 8 workers busy only 61 % of the time.
// A slot that gave up (MAX_START_FAILURES in a row, workerAt) holds no worker and no job,
// so it would look the least loaded and take every call; it is skipped while any slot lives.
function leastLoadedSlot(pool, avoid) {
  const inFlight = new Map(pool.map((w) => [w, 0]))
  for (const { worker } of pending.values()) if (inFlight.has(worker)) inFlight.set(worker, inFlight.get(worker) + 1)
  const skip = avoid != null && pool.length > 1 ? avoid % pool.length : -1
  const gaveUp = (slot) => !pool[slot] && (startFailures[slot] ?? 0) >= MAX_START_FAILURES
  const anyLive = pool.some((_, slot) => !gaveUp(slot))
  const from = rr++ % pool.length
  let best = -1
  for (let k = 0; k < pool.length; k++) {
    const slot = (from + k) % pool.length
    if (slot === skip || (anyLive && gaveUp(slot))) continue
    if (best < 0 || inFlight.get(pool[slot]) < inFlight.get(pool[best])) best = slot
  }
  return best
}

function call(
  op,
  args,
  { transfer = [], onEvent, onTiming, worker: pinned, avoid, background = BACKGROUND_OPS.has(op) } = {},
) {
  if (pendingCancel !== null && !background) {
    const reason = pendingCancel
    pendingCancel = null
    return Promise.reject(abortError(reason))
  }
  const pool = getPool()
  // `pinned` forces a specific worker (learned backends load a heavy per-worker
  // runtime once — see detectKeypoints); otherwise the least busy worker, skipping
  // `avoid` (a worker busy with pinned work, e.g. GPU matching) when there is any
  // other worker to use.
  const slot = pinned != null ? pinned % pool.length : leastLoadedSlot(pool, avoid)
  let worker
  try {
    worker = workerAt(pool, slot)
  } catch (err) {
    return Promise.reject(err)
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    const entry = {
      resolve,
      reject,
      onEvent,
      onTiming,
      worker,
      background,
      started: performance.now(),
      postMessageMs: 0,
    }
    pending.set(id, entry)
    try {
      // A shared buffer (core/bigArray.js) cannot be in the list; it crosses uncopied.
      worker.postMessage({ id, op, args }, postableTransfer(transfer))
      entry.postMessageMs = performance.now() - entry.started
    } catch (err) {
      pending.delete(id)
      reject(err)
    }
  })
}

// ── Drop-in compute API (mirrors core/features/sift.js + core/features/{bruteforce,verify}.js) ─────────

export function detectKeypoints(url, options = {}, { onLog } = {}) {
  // A learned (ONNX) detector loads a heavy runtime (~26 MB wasm + model + a WebGPU device)
  // per worker on first use. Round-robining it across the pool makes the first
  // POOL_SIZE images each initialize independently — in parallel, contending for
  // the GPU — which stalls hard. Pin it to one worker so that happens exactly
  // once; SIFT (tiny wasm) stays round-robin. Streams init/backend log lines.
  const learned = isLearnedDetector(options.detector)
  return call('detect', [url, options], {
    worker: learned ? 0 : undefined,
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Turn search (stores/matching/turnSearch.js): a small SIFT look at a photo, and how
// two such looks are turned against each other. Spread across the pool.
export function turnProbeFeatures(url, options = {}) {
  return call('turnProbeFeatures', [url, { ...options }])
}
export function turnProbeMatch(a, b, options = {}) {
  return call('turnProbeMatch', [a, b, { ...options }])
}

// Image sharpness/exposure score for one image (Tools ▸ Images ▾ ▸ Image quality).
// Spread across the pool; `mask` is the stored mask dataUrl or null.
export function imageQuality(url, options = {}) {
  return call('imageQuality', [url, { ...options }])
}

// Cut ZNCC templates out of the reference film scan (F4 auto-measurement). Once
// per run; any worker will do (no heavy per-worker runtime to warm up).
export function prepareFiducialTemplates(url, obs, options = {}, { onLog } = {}) {
  return call('prepareFiducialTemplates', [url, obs, options], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Match those templates in one target scan. `templates` are structured-cloned
// into every call by design — do NOT add their buffers to a transfer list here,
// they are reused across all images of the sensor and transferring would detach
// them after the first.
// Half-frame reseau (SAT-5, workers/ops/film.js): the crosses grown from one, the
// halves' agreement under candidate fits, and the stitched frame (a TIFF Blob).
export const growReseau = (url, options) => call('growReseau', [url, options])
export const reseauOverlapScore = (urlA, urlB, options) => call('reseauOverlapScore', [urlA, urlB, options])
export const stitchReseauFrame = (urlA, urlB, options, { onLog, onProgress } = {}) =>
  call('stitchReseauFrame', [urlA, urlB, options], {
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
    },
  })
// Panoramic strips (core/sfm/panoramic.js, workers/ops/film.js): one strip's segments
// as frame images, [TIFF Blob] in segment order.
export const splitPanoramicStrip = (url, options, { onLog, onProgress } = {}) =>
  call('splitPanoramicStrip', [url, options], {
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
    },
  })

// Reseau crosses in one scan (SAT-5, workers/ops/film.js detectReseau).
export function detectReseau(url, options, { onLog } = {}) {
  return call('detectReseau', [url, options], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

export function detectFiducials(url, templates, predictions, options = {}, { onLog } = {}) {
  return call('detectFiducials', [url, templates, predictions, options], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Checker GCP targets near their predictions (workers/ops/targets.js detectTargets):
// predictions [{ key, x, y, radius, quadRadius }] → { results: [{ key, x, y, score }] }.
export function detectTargets(url, predictions) {
  return call('detectTargets', [url, predictions.map((p) => ({ ...p }))])
}

// AprilTag tag36h11 targets, or the markers of an ArUco dictionary (`dict`, '4x4_50' …),
// anywhere in one photo (workers/ops/targets.js detectTagsInPhoto)
// → { tags: [{ id, hamming, score, x, y, contrast }] }.
export function detectTagsInPhoto(url, dict = null) {
  return call('detectTagsInPhoto', [url, dict])
}

export function detectFiducialSpots(url, options = {}, { onLog } = {}) {
  // Modal settings are commonly a Vue reactive Proxy. Proxies are not supported
  // by the browser's structured-clone algorithm, so materialize the small,
  // primitive-only options bag before it crosses postMessage.
  return call('detectFiducialSpots', [url, { ...options }], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Automatic fiducials (workers/ops/film.js): one scan's first pass, the patches at
// marks for a slot's exemplar, and the exemplar searches on one scan.
export const detectFiducialsAuto = (url, positions) => call('detectFiducialsAuto', [url, { positions }])
export const fiducialPatches = (url, points, h) =>
  call('fiducialPatches', [url, points.map(({ x, y }) => ({ x, y })), h])
export const fiducialSearch = (url, items) =>
  call('fiducialSearch', [
    url,
    items.map(({ slot, exemplar, px, py, radius }) => ({
      slot,
      exemplar: { data: exemplar.data, size: exemplar.size },
      px,
      py,
      radius,
    })),
  ])

// Image retrieval (core/features/retrieval.js). The descriptors and samples are the
// caller's disposable copies, so they are transferred; the vectors for top-k go shared
// (core/bigArray.js sharedArray) or are cloned per call.
export const retrievalCodebook = (samples, dim, opts, { avoidWorker } = {}) =>
  call('retrievalCodebook', [samples, dim, opts], { transfer: [samples], avoid: avoidWorker })
export const retrievalEncode = (desc, dim, codebook, words, { avoidWorker } = {}) =>
  call('retrievalEncode', [desc, dim, codebook, words], { transfer: [desc], avoid: avoidWorker })
// `extra` > 0: k plus up to `extra` spread-out picks from the `pool` best (diverseSimilar).
export const retrievalTopK = (vectors, len, k, from, to, { avoidWorker, extra = 0, pool = 0 } = {}) =>
  call('retrievalTopK', [vectors, len, k, from, to, extra, pool], { avoid: avoidWorker })

export function matchDescriptors(descA, descB, options = {}, { onTiming, avoidWorker } = {}) {
  // No transfer: structured-clone copies the descriptors so the caller's
  // in-memory buffers (reused across pairs) are not detached.
  return call('match', [descA, descB, options], { onTiming, avoid: avoidWorker })
}

// WebGPU brute-force matching (workers/gpu/matchGpu.js). All three ops pin ONE
// worker: WebGPU gives every worker its own device, and the per-run descriptor
// cache lives in that device's memory — spread over the pool, it would be held in
// POOL_SIZE copies (~0.5 GB each on a 128-image run). Other work passes `avoidWorker` to keep off
// this slot while a GPU run is active. No transfer: descriptors are cloned so the
// caller's per-run cache stays usable for a resend or a WASM fallback.
export const GPU_MATCH_WORKER = 0
export const matchGpuBegin = (opts) => call('matchGpuBegin', [opts], { worker: GPU_MATCH_WORKER })
export const matchGpuEnd = (opts) => call('matchGpuEnd', [opts], { worker: GPU_MATCH_WORKER })
export function matchDescriptorsGpu(args, { onTiming } = {}) {
  return call('matchGpu', [args], { worker: GPU_MATCH_WORKER, onTiming })
}

// LightGlue joint match. Pinned to worker 0 for the same reason SuperPoint is —
// one heavy ORT session, loaded once — so concurrent pairs serialize on it rather
// than each booting their own runtime. Streams first-run init log lines.
export function matchLightGlue(args, { onLog, onTiming } = {}) {
  return call('matchLightGlue', [args], {
    onTiming,
    worker: 0,
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// FlexGlue match (core/features/flexglue.js). Pinned to worker 0 like LightGlue: its two
// ORT sessions and the per-photo feature cache live there, and its runs serialize.
export function matchFlexGlue(args, { onLog, onTiming } = {}) {
  return call('matchFlexGlue', [args], {
    onTiming,
    worker: 0,
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

export function verifyMatches(kpsA, kpsB, matches, options = {}, { onTiming, avoidWorker } = {}) {
  return call('verify', [kpsA, kpsB, matches, options], { onTiming, avoid: avoidWorker })
}

// Packed verification (core/features/verify.js `packMatchedPoints`): the two
// coordinate buffers are TRANSFERRED — they are built per call and never reused.
export function verifyPointPairs(ptsA, ptsB, options = {}, { onTiming, avoidWorker } = {}) {
  return call('verifyPoints', [ptsA, ptsB, options], {
    onTiming,
    avoid: avoidWorker,
    transfer: [ptsA.buffer, ptsB.buffer],
  })
}

export const sparseMetrics = (packed) => call('sparseMetrics', [packed])
export const refineSparse = (packed, settings, constraints = {}) =>
  call('refineSparse', [packed, settings, constraints])
// Tools ▸ Model ▾ ▸ Optimize cameras (core/sfm/gradualSelection.js optimizeCameras).
export const optimizeSparse = (packed, settings, constraints = {}) =>
  call('optimizeSparse', [packed, settings, constraints])
// A model merged from pieces, held to its control in one solve (gradualSelection.js
// anchorSparseModel).
export const anchorSparse = (packed, constraints = {}) => call('anchorSparse', [packed, constraints])
export const readRasterWindow = (file, options = {}) => call('readRasterWindow', [{ file, ...options }])
// Find GCPs ▸ Sentinel-2 (workers/ops/io.js): a scene window read over HTTP ranges,
// back as GeoTIFF bytes.
export const fetchSentinel2Window = (request) => call('fetchSentinel2Window', [request])
// Co-register DEM ▸ Copernicus DEM (workers/ops/io.js): the 1° tiles over a box, joined,
// back as GeoTIFF bytes.
export const fetchCopDemMosaic = (request) => call('fetchCopDemMosaic', [request])
// GEM-15 (workers/ops/io.js): the 1° cells over a box on one 15 m UTM grid, likewise.
export const fetchGem15Mosaic = (request) => call('fetchGem15Mosaic', [request])
// Find GCPs (workers/ops/referenceGcps.js): the ortho's COG / preview and the
// reference's original File go over as handles; the worker reads windows itself.
export const findReferenceMatches = (request, { onLog } = {}) =>
  call('findReferenceMatches', [request], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
// Find GCPs ▸ Terrain (workers/ops/referenceGcps.js alignTerrain): the sparse points
// aligned to a reference DEM by ICP; the DEM's original File goes over as a handle.
export const alignTerrain = (request, { onLog } = {}) =>
  call('alignTerrain', [request], {
    transfer: [request.points.buffer],
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })

// SAM2 smart-mask selection (F12). All three ops pin worker 0 so the heavy ORT
// encoder/decoder sessions load once AND the per-uuid embedding cache (held in
// workers/ops/segment.js module scope) is on the worker every call reaches.
//
// The film frame on one photo (workers/ops/mask.js): margins in the px of the reduced
// raster it was searched at, with its size and scale (sx, sy) and the native size.
export function detectPhotoFrame(url, options = {}) {
  return call('detectPhotoFrame', [url, { ...options }])
}

// The colour key and flat areas on one photo (workers/ops/mask.js): a 0/1 mask at the
// reduced size it was worked out at, with that size, the native size and the shares.
export function contentMaskPhoto(url, options = {}) {
  return call('contentMaskPhoto', [url, { ...options }])
}

// Text on one photo (workers/ops/ocr.js): `{ lines: [{ quad, score, text, textScore,
// angle }], natW, natH, … }`, quads in native pixels. Spread over the pool, one photo
// per worker; `read: false` finds the lines without reading them.
export function readPhotoText(url, options = {}, { onLog } = {}) {
  return call('readPhotoText', [url, options], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// segmentEncode: run the image encoder once, cache embeddings under `uuid`.
// Streams first-run init/log lines. Resolves to { uuid, width, height, ms }.
export function segmentEncode(uuid, url, options = {}, { onLog } = {}) {
  return call('segmentEncode', [uuid, url, options], {
    worker: 0,
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// segmentDecode: run the decoder for `points` ([{ x, y, positive }] in the
// encoded raster's pixel space) against the cached embedding. Resolves to
// { uuid, width, height, mask: Uint8Array(w·h), iou, ms }.
export function segmentDecode(uuid, points, options = {}, { onLog } = {}) {
  return call('segmentDecode', [uuid, points, options], {
    worker: 0,
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// segmentForget: drop cached embeddings (one uuid, or all when uuid is null).
export function segmentForget(uuid = null) {
  return call('segmentForget', [uuid], { worker: 0 })
}

// TIFF decode + re-encode (geotiff, ~seconds for a large raster) — dispatched
// over the pool like detect/match so a batch of TIFFs transcodes in parallel
// across the pool instead of blocking the main thread one file at a time.
// `onThumbnail(blob, width, height)` fires once decode finishes, well before
// the full-res result resolves, so callers can show a preview early.
export function transcodeTiff(blob, jpegQuality, { onThumbnail, onDisplay } = {}) {
  return call('transcodeTiff', [blob, jpegQuality], {
    onEvent:
      onThumbnail || onDisplay
        ? (ev, a) => {
            if (ev === 'thumbnail') onThumbnail?.(...a)
            else if (ev === 'display') onDisplay?.(...a)
          }
        : undefined,
  })
}

// One mask file → the stored mask PNG for a w×h image (TIFF included), merged into
// `base` when given. Dispatched over the pool like the TIFF transcode.
export function maskFromFile(file, w, h, base = null) {
  return call('maskFromFile', [file, w, h, base])
}

// A photo's mask layers (core/mask.js ▸ Layers), on the pool: the painted layer that
// turns `base` into `mask`, and the mask `base` and `paint` make. PNG Blobs or null;
// → a PNG Blob, or null for an empty layer or mask.
export function maskPaintLayer(mask, base) {
  return call('maskPaintLayer', [mask, base])
}
export function maskCompose(base, paint) {
  return call('maskCompose', [base, paint])
}

// A TIFF past the canvas limit → its tiled pyramid (workers/rasterSource.js).
// → { kind: 'pyramid', index, blob, displayBlob, thumbBlob, srcInfo, ms }
export function buildPyramid(blob, { onProgress } = {}) {
  return call('buildPyramid', [blob], {
    onEvent: onProgress
      ? (ev, a) => {
          if (ev === 'progress') onProgress(...a)
        }
      : undefined,
  })
}

// The three long-running ops share one streaming shape: intermediate `log` /
// `progress` events during the run, a final result on resolve. This factory wires
// the { onLog, onProgress } hooks to the worker's event stream.
// Any other event goes to `onEvent(ev, args)` (Stage A's per-map 'map' stream).
// `worker` pins the call to one pool slot (a caller spreading one job over the pool).
function streamingOp(op) {
  return (input, { onLog, onProgress, onEvent, transfer = [], worker, background } = {}) =>
    call(op, [input], {
      transfer,
      worker,
      background,
      onEvent: (ev, args) => {
        if (ev === 'log') onLog?.(...args)
        else if (ev === 'progress') onProgress?.(...args)
        else onEvent?.(ev, args)
      },
    })
}

// Incremental SfM (see core/sfm/sfm.js). `onLog`/`onProgress` fire during the run;
// resolves to a compact transferable result; the reconstruction store expands it
// with resultCodec after ownership of the buffers reaches the main thread.
export const reconstruct = streamingOp('reconstruct')

// The parts of a split fusion plan's pre-pass `token`, back to the plan's worker
// (workers/ops/dense.js fusePlanAnswer). Pinned to that worker.
export function fusePlanAnswer(token, parts, worker) {
  return call('fusePlanAnswer', [token, parts], { worker })
}

// A streamed depth map of run `token` was saved: the worker computing it may go on
// (workers/ops/dense.js backpressure). Pinned to that worker.
export function depthAck(token, worker) {
  return call('depthAck', [token], { worker })
}

// Dense Stage A — Build Depth Maps (PatchMatch MVS, see core/dense/mvs.js). Resolves to
// { maps: [{ uuid, width, height, K, R, t, depth, cost, rgb, displayBlob }] }.
// With `settings.streamMaps` each finished map is instead emitted as a 'map' event
// (its planes transferred) and the result carries no maps: the caller persists and
// drops them, and runs the cross-view filter itself (filterDepthMaps).
export const computeDepthMaps = streamingOp('computeDepthMaps')
// Whether a depth-map run on `worker` would use the GPU: resolves to { gpu }.
export const depthBackend = (worker = 0) => call('depthBackend', [], { worker })

// The cross-view filter over SAVED depth maps (file handles, read on demand). Emits
// one 'filtered' event per map ({ uuid, depth, coverage }, the filtered plane
// transferred) for the caller to write back; resolves to { stats, totals }.
export const filterDepthMaps = streamingOp('filterDepthMaps')

// Dense Stage B — fuse the Stage A depth maps into a coloured point cloud. Resolves to
// { cloud: { count, pos, col, nrm }, summary, refused, mapBuffers } (fused in slabs
// when one piece would exceed the memory budget).
export const densify = streamingOp('densify')

// Products — DEM (rasterise a height grid in the chosen frame). Resolves to the
// grid { width, height, gsd, originX, originY, data, mask, zMin, zMax, frame,
// crs, unit, previewBlob }. See core/products/dem.js.
export const generateDem = streamingOp('generateDem')
// A tiled DEM split over the pool (workers/ops/dem.js, reconstruction/productRuns.js):
// generateDem on one worker answers `{ split }` and keeps the GeoTIFF writer; the others
// take blocks from the shared counter `next` (demBlocks), each block arriving as
// `onBlock(block)` with its arrays transferred, and go back to the writer (demCogAdd).
export const demBlocks = (pos, plan, geom, opts, next, { onBlock, worker } = {}) =>
  call('demBlocks', [pos, plan, geom, opts, next], {
    worker,
    onEvent: (ev, args) => ev === 'block' && onBlock?.(args[0]),
  })
export const demCogAdd = (block, { worker }) =>
  call('demCogAdd', [block], { worker, transfer: [block.data.buffer, block.measured.buffer] })
export const demFinish = ({ onLog, onProgress, worker } = {}) =>
  call('demFinish', [], {
    worker,
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
    },
  })

// Products — orthophoto (reproject each DEM cell into the cached depth maps).
// Resolves to { width, height, gsd, originX, originY, covered, stats, cog: Blob (the
// tiled RGBA GeoTIFF — the ortho has no other pixel store), previewBlob, … }.
// See core/products/ortho.js orthorectifyTiled and workers/ops/ortho.js.
export const generateOrtho = streamingOp('generateOrtho')
// An ortho split over the pool (workers/ops/ortho.js, reconstruction/productRuns.js):
// the plan and the GeoTIFF writer on one worker, the shares on the others. A share's
// finished blocks arrive as `onBlock(block)`, their arrays transferred.
export const orthoPlan = streamingOp('orthoPlan')
export const orthoShare = (input, plan, groupIndices, workers, claims, { onLog, onProgress, onBlock, worker } = {}) =>
  call('orthoShare', [input, plan, groupIndices, workers, claims], {
    worker,
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
      else if (ev === 'block') onBlock?.(args[0])
    },
  })
export const orthoCogAdd = (block, { worker }) =>
  call('orthoCogAdd', [block], {
    worker,
    transfer: [block.rgba.buffer, ...(block.labels ? [block.labels.buffer] : [])],
  })
export const orthoFinish = (parts, { onLog, onProgress, worker } = {}) =>
  call('orthoFinish', [parts], {
    worker,
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
    },
  })

// Reflectance map (workers/ops/reflectance.js): the panels' radiance, then the map split
// over the pool like the orthophoto: the writer on one worker (begin / add / finish),
// the shares' blocks arriving as `onBlock(block)` with their data transferred.
export const reflectancePanels = streamingOp('reflectancePanels')
export const reflectanceBegin = (input, { onLog, worker } = {}) =>
  call('reflectanceBegin', [input], { worker, onEvent: (ev, args) => ev === 'log' && onLog?.(...args) })
export const reflectanceAdd = (block, { worker }) =>
  call('reflectanceAdd', [block], { worker, transfer: [block.data.buffer] })
export const reflectanceFinish = ({ worker } = {}) => call('reflectanceFinish', [], { worker })
export const reflectanceShare = (input, ids, { onLog, onProgress, onBlock, worker } = {}) =>
  call('reflectanceShare', [input, ids], {
    worker,
    onEvent: (ev, args) => {
      if (ev === 'log') onLog?.(...args)
      else if (ev === 'progress') onProgress?.(...args)
      else if (ev === 'block') onBlock?.(args[0])
    },
  })

// Tools ▸ Products ▾ — contours / terrain derivatives / polygon clip of a DEM or
// ortho (see workers/ops/rasterTools.js `demTool`). A DEM plane is a copy, transferred
// in; an ortho is clipped from a window of its COG file, read in the worker.
export const demTool = streamingOp('demTool')
// A window of a block-built DEM's COG as a height grid (SAT-3): ({ dem, rect, maxCells })
// → { width, height, gsd, originX, originY, data, mask, level } | null.
export const readDemWindow = (input) => call('readDemWindow', [input])
// A block-built DEM as an ESRI ASCII grid Blob, streamed from its COG in row bands.
export const demAscii = streamingOp('demAscii')

// Products ▸ DEM ▸ Symbology… — { grid, style } → { previewBlob }: the DEM's preview
// re-baked in a new style (workers/ops/dem.js `demPreview`).
export const demPreview = streamingOp('demPreview')

// An orthophoto file made from its stored COG — { file, format: 'geotiff'|'png'|'jpeg',
// deflate, quality, crs } → { blob, width, height } (workers/ops/export.js exportOrtho).
export const exportOrthoFile = streamingOp('exportOrtho')
// An orthophoto as a JPEG-compressed tiled GeoTIFF with an internal mask, from a COG —
// { file, quality, crs } → { blob, width, height, tiles } (workers/ops/export.js).
export const exportOrthoJpeg = streamingOp('exportOrthoJpeg')
// A GeoPackage file's feature tables, read for an import (workers/ops/io.js):
// { file } → { layers: [{ table, features, crs, srsName, wkt, skipped }] }
export const readGeoPackageFile = (input) => call('readGeoPackageFile', [input])
// A vector layer (its GeoJSON FeatureCollection) as a GeoPackage: { fc, table, srs } → { blob }
export const exportGeoPackage = streamingOp('exportGeoPackage')
// An orthophoto as Web Mercator map tiles, MBTiles or an XYZ zip
// (workers/ops/webTiles.js) → { blob, tiles, minZoom, maxZoom }.
export const exportWebTiles = streamingOp('exportWebTiles')
export const warpRaster = streamingOp('warpRaster')

// Products — mesh (screened Poisson over the dense cloud, see core/products/mesh.js).
// Input { dense:{ count, pos, col, nrm }, settings }; resolves to
// { mesh:{ nVerts, count, pos, idx, col }, denseHome:{ pos, col, nrm } }.
export const meshify = streamingOp('meshify')
// Build Mesh in tiles over the pool (workers/ops/mesh.js): meshPrepare { dense, settings,
// runId } on one worker → { mesh } when one solve fits, else { share, tiles }; meshTile
// { share, index } anywhere → { part, stats }; meshFinish { runId, results } on the
// preparing worker → { mesh }.
export const meshPrepare = streamingOp('meshPrepare')
export const meshTile = streamingOp('meshTile')
export const meshFinish = streamingOp('meshFinish')
// Mesh texture (workers/ops/texture.js), split over the pool by
// stores/reconstruction/meshTexture.js: begin, layout, add and finish on the worker that
// holds the run (pinned), the visibility and the bake in shares of the views.
export const textureBegin = streamingOp('textureBegin')
export const textureVisibility = streamingOp('textureVisibility')
export const textureLayout = streamingOp('textureLayout')
export const textureBake = streamingOp('textureBake')
export const textureBakeAdd = (input, { worker, transfer = [] } = {}) =>
  call('textureBakeAdd', [input], { worker, transfer })
export const textureFinish = streamingOp('textureFinish')
export const textureAbort = (runId, { worker } = {}) => call('textureAbort', [runId], { worker })

// Level-of-detail octree of a resident cloud (core/lod/build.js) into the given
// directory handle: { cloud: { count, pos, col?, attributes? }, dir, name } (buffers
// transferred). Resolves to the octree's metadata ({ dataFile, hierarchyFile, root,
// layout, spacing, nodeCount, dataBytes, points, levels }).
export const buildLod = streamingOp('buildLod')

// Points of an octree into memory (core/lod/extract.js): { lod, data: File, hierarchy:
// File, box?, maxPoints?, minSpacing?, classes?, fields? } → { cloud, plan }.
export const extractLod = streamingOp('extractLod')

// A streamed cloud to a LAS / binary PLY / XYZ file, node by node
// (core/lod/exportStream.js): { lod, data, hierarchy, format, color } → { blob, count }.
export const exportLod = streamingOp('exportLod')

// Hierarchical 3D Tiles (workers/ops/tiles3d.js) → { blob (the zip), tiles, … }.
// Points: { lod, data, hierarchy } (an octree's files) or { cloud } (a COPY, built
// into an octree in the worker), plus { sim, origin, transform, color }. Mesh: { mesh,
// texture?, sim, origin, transform, color, tileTriangles } (copies, transferred).
export const exportPointTiles = streamingOp('exportPointTiles')
export const exportMeshTiles = streamingOp('exportMeshTiles')

// An edit of a streamed cloud into a new octree (core/lod/transform.js):
// { lod, data, hierarchy, dir, name, mode, settings } → the new octree's metadata.
export const transformLod = streamingOp('transformLod')
// The same edit's tiles on the pool (workers/ops/lod.js): plan, one tile into a
// temporary file, and dropping the octree a worker kept open for its tiles.
export const planLodEdit = streamingOp('planLodEdit')
export const editLodTile = streamingOp('editLodTile')
export const releaseLodSource = (worker) => call('releaseLodSource', [], { worker })
// An octree build on the pool (workers/ops/lod.js): buildLod / transformLod with `pool`
// sort the points into chunks; then each chunk's subtree on any worker, and the join.
export const buildLodChunk = streamingOp('buildLodChunk')
export const finishLodPool = streamingOp('finishLodPool')

// A COPC file imported as it is (core/lod/copc.js): { file, dir, name } → the cloud's
// `lod` metadata (format 'copc'); the file is copied into `dir` as `${name}.copc.laz`.
export const importCopc = streamingOp('importCopc')

// Cloud editing — crop / filter / merge over flat (dense) clouds. See
// core/products/cloudEdit.js. Input { mode, clouds:[{ id, count, pos, col, nrm }],
// settings }; the source buffers are TRANSFERRED in and round-tripped back under
// `home[]` (keyed by cloud id) so the store can re-attach them. Resolves to
// { cloud:{ count, pos, col?, nrm? }, home }.
export const editCloud = streamingOp('editCloud')
// One step of Classify Points over the pool (core/products/classifyTiled.js):
// { step, input } with the cloud's arrays in shared memory, read and written in place.
export const classifyStep = streamingOp('classifyStep')
// Mesh area & volume (core/products/meshEdit.js meshMeasure) on a worker: { pos, idx } is
// cloned, not transferred, with the counts in use (the buffers may hold more).
// → { area, volume, triangles, components, … }.
export const measureMesh = (mesh) =>
  call('measureMesh', [{ pos: mesh.pos, idx: mesh.idx, count: mesh.count, nVerts: mesh.nVerts }])

// Import — parse a point-cloud / mesh file (PLY / LAS / LAZ / XYZ text) off the
// main thread. The File goes over as a handle (never read on this thread); the
// worker reads it in slices. Resolves to { parsed, stats } with the flat cloud
// buffers transferred back.
export function parseCloudFile(file, { onLog } = {}) {
  return call('parseCloud', [{ file, name: file.name }], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Decode + classify a georeferenced raster (reference DEM / orthophoto) off the
// main thread — a 200 MB REMA tile decoded on the UI thread is the same trap
// parseCloudFile exists to avoid. `forceKind` ('dem'|'ortho') skips the sniff.
// Resolves to { meta, plane }; `plane` is transferred both ways (no clone).
// `window` ([x0, y0, x1, y1] pixels): read only that part of the raster, `factor` cells as
// one (workers/ops/io.js); `around`: the columns in a turn, for a window that goes on over
// the 180° meridian at the raster's other end (core/io/projectRasterWindow.js).
export function parseRasterFile(
  buffer,
  name,
  { forceKind = null, style = null, previewOnly = false, window = null, factor = 1, around = null, onLog } = {},
) {
  return call(
    'parseRaster',
    [
      {
        ...(buffer instanceof Blob ? { file: buffer } : { buffer }),
        name,
        forceKind,
        style,
        previewOnly,
        window,
        factor,
        around,
      },
    ],
    {
      transfer: buffer instanceof Blob ? [] : [buffer],
      onEvent: onLog
        ? (ev, a) => {
            if (ev === 'log') onLog(...a)
          }
        : undefined,
    },
  )
}

// Recompute only a styled raster's ≤1024 px preview PNG for a new style — no
// full-resolution plane, no OPFS write. Milliseconds where parseRasterFile is
// seconds, which is what lets a restyle repaint immediately; the full plane is
// re-decoded lazily on the next sample. Resolves to { style, previewDataUrl }.
export function restyleRasterPreview(source, name, style, { onLog, cacheKey, rangesOnly = false } = {}) {
  const isFile = source instanceof Blob
  return call(
    'restyleRasterPreview',
    [{ ...(isFile ? { file: source } : { buffer: source }), name, style, cacheKey, rangesOnly }],
    {
      worker: POOL_SIZE - 1,
      transfer: isFile ? [] : [source],
      onEvent: onLog
        ? (ev, a) => {
            if (ev === 'log') onLog(...a)
          }
        : undefined,
    },
  )
}

// Undistorted-image export — resample one image into the pinhole frame the sparse
// model lives in, off the main thread. One image per call so peak memory is one
// image, not the batch (a 100 MP scan is ~400 MB as RGBA). Resolves to
// { bytes, width, height, K, rect, mime }; `bytes` is transferred back.
export function undistortImage(args, { onLog } = {}) {
  return call('undistortImage', [args], {
    onEvent: onLog
      ? (ev, a) => {
          if (ev === 'log') onLog(...a)
        }
      : undefined,
  })
}

// Exports — serialize a cloud / mesh to a file off the main thread (workers/ops/
// export.js). Pass COPIES of the store's typed arrays (one per array, never a view
// of a shared buffer): they are transferred in. Resolves to { blob, count }; the
// Blob posts back as a handle, whatever its size.
function exportOp(op, key) {
  return (input, { onLog } = {}) =>
    call(op, [input], {
      transfer: transferList(input[key]),
      onEvent: onLog
        ? (ev, a) => {
            if (ev === 'log') onLog(...a)
          }
        : undefined,
    })
}
// cloud: { count, pos, col?, nrm?, attributes? } (flat); format 'ply' | 'ply-ascii' |
// 'xyz' | 'las' | 'laz'; plus { color, sim, cell, crsCode, geographic }.
export const exportCloudFile = exportOp('exportCloud', 'cloud')
// mesh: { nVerts, count, pos, idx, col?, uv? }; format 'ply' | 'ply-ascii' | 'obj' | 'stl'
// | 'glb'; plus { color, sim, texture?, name } → { blob, count, ext } (a textured OBJ is a zip).
export const exportMeshFile = exportOp('exportMesh', 'mesh')

// Every distinct buffer under a flat cloud/mesh — a transfer list may not name one twice.
function transferList(obj) {
  const out = new Set()
  for (const v of Object.values(obj || {})) {
    if (ArrayBuffer.isView(v)) out.add(v.buffer)
    else if (v && typeof v === 'object') for (const a of Object.values(v)) if (ArrayBuffer.isView(a)) out.add(a.buffer)
  }
  return [...out]
}

// A one-shot conversion: the least busy worker but worker 0, where the GPU and learned
// runtimes are pinned (a fixed slot wraps onto it in a one-worker pool and can land on a
// worker holding a pinned run's state).
export const prepareRasterCog = (file, meta) => call('prepareRasterCog', [{ file, meta }], { avoid: 0 })
