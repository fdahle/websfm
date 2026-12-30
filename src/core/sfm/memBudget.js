// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Sparse-SfM memory preflight. Unlike a thrown JS exception, renderer OOM is not
// catchable: the browser kills the whole tab, and a worker that runs out of heap dies
// silently. Estimate the peak before constructing the worker input and refuse — or,
// when guided track extension is what tips it over, run without it — rather than die.
//
// Two kinds of memory, because they hit different ceilings:
//   heap    — JS objects, Maps, arrays of numbers. Capped per isolate (renderer and
//             each worker separately) at ~4 GB by V8's pointer-compression cage
//             (`jsHeapSizeLimit`); a page cannot raise it.
//   buffers — ArrayBuffer / typed-array backing stores and wasm memory. They live
//             outside that cage (one Chrome worker held 7.2 GB of Float64Arrays with a
//             108 MB heap, 2026-10-08), so only the machine's memory bounds them.
// Since the compact-memory work (keypoint sets, the track arena, packed
// matches) nearly all of the SfM data is buffers; the heap holds per-pair and
// per-image records, transient per-observation number arrays and guided extension's
// keypoint grids.
//
// The constants come from the headless bench's worker-heap sampler (scripts/bench/
// lib/worker-heap.mjs), per keypoint / match / observation, ×`margin` for allocator slack
// and run-to-run variation. Measured values: HANDOVER ▸ B-mem.

export const SPARSE_HEAP_FRACTION = 0.86

// Fitted 2026-10-08 (HANDOVER ▸ B-mem) on South Building (128 images, 1.07 M keypoints,
// 0.92 M matches: worker heap 0.12 GB, heap + buffers 0.35 GB) and GeoScan PUTI (444,
// 1.43 M, 0.99 M: 0.16 / 0.50 GB), rounded up. The sampler's heap figure includes
// uncollected garbage, so these are generous; the model projects 0.22 / 0.26 GB of
// heap and 0.30 / 0.44 GB of worker buffers (×margin) against the 0.12 / 0.16 and
// 0.23 / 0.34 GB measured. Monster (4.5 M keypoints) projects 0.78 GB of heap.
export const SPARSE_MEMORY_MODEL = {
  margin: 1.25,
  // Renderer: the worker input, built as typed arrays and transferred.
  rendererBufPerKeypoint: 24, // Float64 xy + Float32 scale + RGB + colour mask (core/sfm/keypointSet.js)
  rendererBufPerMatch: 8, // packed Uint32 pair
  rendererHeapPerKeypoint: 2, // the per-image/per-pair input records, amortised
  // Worker heap (the ceiling that matters): per-pair records, the registration
  // correspondence cache, transient per-observation number arrays.
  workerHeapBase: 32 * 1024 ** 2,
  workerHeapPerObservation: 64,
  workerHeapPerKeypoint: 64,
  // Worker buffers: keypoint sets (input + a folded copy + a transient fold), packed
  // matches (input + the run's clone), the track arena and BA marshalling.
  workerBufPerKeypoint: 64, // + the scale, shared by every copy (4)
  workerBufPerMatch: 16,
  workerBufPerObservation: 40,
  // The wasm solver (crates/reconstruction bundle.rs) — its own linear memory, capped
  // at 4 GiB by wasm32 whatever the device has. Per observation: the copied inputs
  // (index, pixel, weight: 24) + the unpacked observation (40) + two CSR indices (8)
  // + the Huber median's sort buffer (8). Per point: the f64 input and output (48), f64
  // working, tentative and step copies, C, gp, C⁻¹, C⁻¹·gp (~325). The reduced camera system is
  // block-sparse: two copies (S and the damped, eliminated one) of a 6×6 f64 block per
  // co-visible camera pair (2·288 + index), at most `solverCovisible` partners per
  // camera, plus the dense Cholesky copy + factor below DENSE_MAX_N (16·n², n ≤ 4096).
  solverPerObservation: 80,
  solverPerPoint: 325,
  solverPerCameraPair: 600,
  solverCovisible: 150,
  solverDenseMaxN: 4096,
  // Average track length turning observations into points (measured 3–4 on the bench sets).
  observationsPerPoint: 3,
  // Guided track extension: its keypoint grids (heap) on top of the descriptors. Its
  // search in the crate (guided.rs) copies the points (≤ 3 reference descriptors and the
  // views, ~420 B a point) and up to 64 MB of one group of cameras into the solver's
  // memory: less than the bundle adjustment before it takes there, so solverWasmBytes
  // covers it.
  guidedHeapPerKeypoint: 24,
  // With a track census (trackCensus.js): the observations guided extension may add to
  // the matched keypoints, as a fraction of them. It added 0.8 % on a 60-image Mill19
  // subset (1,982 of 261 k); 5 % leaves room.
  guidedObservationAllowance: 0.05,
}

/**
 * @param {{keypointCount?: number, matchCount?: number, imageCount?: number,
 *   descriptorBytesPerKeypoint?: number, guided?: boolean}} counts
 *   `descriptorBytesPerKeypoint` > 0 means guided extension runs (128: uint8 RootSIFT)
 *   unless `guided` says otherwise.
 */
export function projectSparsePeakBreakdownBytes(
  {
    keypointCount = 0,
    matchCount = 0,
    imageCount = 0,
    descriptorBytesPerKeypoint = 0,
    guided = descriptorBytesPerKeypoint > 0,
    census = null,
  } = {},
  model = SPARSE_MEMORY_MODEL,
) {
  const C = Math.max(0, imageCount)
  const K = Math.max(0, keypointCount)
  const M = Math.max(0, matchCount)
  const D = guided ? K * Math.max(0, descriptorBytesPerKeypoint) : 0
  const m = model
  // Observations and points. With a census of the matches (trackCensus.js) they are the
  // keypoints in some match (+ what guided extension may add) and points within
  // census.points; without one, a guess from the keypoint count, about twice what
  // a 60-image subset of a 1,940-image block measured.
  const O = census
    ? Math.ceil(census.observations * (1 + (guided ? m.guidedObservationAllowance : 0)))
    : Math.min(M, Math.ceil(K * 0.85))
  const P = census ? censusPoints(census, O) : null
  const up = (v) => Math.ceil(v * m.margin)
  const rendererHeapBytes = up(K * m.rendererHeapPerKeypoint)
  // The descriptors are built one image at a time and transferred, so at most all of
  // them are resident in the renderer before the worker starts.
  const rendererBufferBytes = up(K * m.rendererBufPerKeypoint + M * m.rendererBufPerMatch + D)
  const guidedHeapBytes = guided ? up(K * m.guidedHeapPerKeypoint) : 0
  const workerHeapBytes =
    up(m.workerHeapBase + O * m.workerHeapPerObservation + K * m.workerHeapPerKeypoint) + guidedHeapBytes
  const solverWasmBytes = projectSolverWasmBytes({ cameras: C, observations: O, points: P }, m)
  // Descriptors are held once: every sub-run shares them (sfm.js cloneSfmInput).
  const workerBufferBytes =
    up(K * m.workerBufPerKeypoint + M * m.workerBufPerMatch + O * m.workerBufPerObservation + D) + solverWasmBytes
  return {
    rendererHeapBytes,
    rendererBufferBytes,
    workerHeapBytes,
    workerBufferBytes,
    guidedHeapBytes,
    guidedBufferBytes: up(D),
    // The solver's linear memory, a hard per-module ceiling (wasmSolverSafe).
    solverWasmBytes,
    wasmSolverSafe: solverWasmBytes <= WASM_SOLVER_LIMIT_BYTES,
    // What the solver was sized for (points null: from the observations).
    observations: O,
    points: P,
    // Per isolate, heap + buffers: what the device has to hold for each.
    rendererBytes: rendererHeapBytes + rendererBufferBytes,
    workerBytes: workerHeapBytes + workerBufferBytes,
    // Device-level reporting only. Renderer and worker do NOT share a V8 heap ceiling,
    // so this must never be compared to either isolate's jsHeapSizeLimit.
    totalBytes: rendererHeapBytes + rendererBufferBytes + workerHeapBytes + workerBufferBytes,
  }
}

// Points from a census: its tracks, at most half its observations (two views a point).
// A track with two keypoints of one image becomes two points, filtering removes others;
// on a 60-image Mill19 subset the run held 84.6 k points before filtering against
// 86.9 k tracks (49.5 k in the final model), and 261 k observations against 351 k
// matched keypoints.
function censusPoints(census, observations) {
  return Math.min(Math.ceil(observations / 2), census.tracks)
}

// wasm32 linear memory is 4 GiB; keep headroom for the allocator, the module's own
// data and the output vector.
export const WASM_SOLVER_LIMIT_BYTES = 3.5 * 1024 ** 3

// Peak wasm memory of the largest bundle adjustment of a run: every camera, every
// observation (`points` defaults from the observations by the average track length).
export function projectSolverWasmBytes({ cameras = 0, observations = 0, points = null }, model = SPARSE_MEMORY_MODEL) {
  const m = model
  const C = Math.max(0, cameras),
    O = Math.max(0, observations)
  const P = points ?? Math.ceil(O / m.observationsPerPoint)
  const pairs = C * Math.min(C, m.solverCovisible + 1)
  const n = Math.min(6 * C, m.solverDenseMaxN)
  return Math.ceil(
    (O * m.solverPerObservation + P * m.solverPerPoint + pairs * m.solverPerCameraPair + 16 * n * n) * m.margin,
  )
}

/**
 * Is a projected peak safe for one isolate?
 * - With a live heap reading, the projected HEAP must fit under SPARSE_HEAP_FRACTION of
 *   that isolate's jsHeapSizeLimit; the projected BUFFERS (if given) must fit the
 *   device budget, which they share with everything else on the machine.
 * - Without one, heap + buffers must fit 75 % of the device budget.
 */
export function sparseMemoryDecision({
  estimateBytes,
  bufferBytes = 0,
  usedHeapBytes = null,
  heapLimitBytes = null,
  fallbackBudgetBytes = null,
  releasedBytes = 0,
}) {
  const estimate = Math.max(0, estimateBytes || 0)
  const buffers = Math.max(0, bufferBytes || 0)
  const deviceLimit =
    Number.isFinite(fallbackBudgetBytes) && fallbackBudgetBytes > 0 ? fallbackBudgetBytes * 0.75 : null
  if (Number.isFinite(heapLimitBytes) && heapLimitBytes > 0 && Number.isFinite(usedHeapBytes) && usedHeapBytes >= 0) {
    const used = Math.max(0, usedHeapBytes - Math.max(0, releasedBytes || 0))
    const limit = heapLimitBytes * SPARSE_HEAP_FRACTION
    const heapSafe = used + estimate <= limit
    const buffersSafe = deviceLimit == null || buffers <= deviceLimit
    return {
      safe: heapSafe && buffersSafe,
      heapSafe,
      buffersSafe,
      estimateBytes: estimate,
      bufferBytes: buffers,
      usedBytes: used,
      limitBytes: limit,
      bufferLimitBytes: deviceLimit,
      source: 'heap',
    }
  }
  if (deviceLimit != null) {
    const safe = estimate + buffers <= deviceLimit
    return {
      safe,
      heapSafe: safe,
      buffersSafe: safe,
      estimateBytes: estimate,
      bufferBytes: buffers,
      usedBytes: null,
      limitBytes: deviceLimit,
      bufferLimitBytes: deviceLimit,
      source: 'device',
    }
  }
  // Unknown platforms still get the estimate in the log; the live watchdog is
  // unavailable there, but refusing every sizeable job without a limit is worse.
  return {
    safe: true,
    heapSafe: true,
    buffersSafe: true,
    estimateBytes: estimate,
    bufferBytes: buffers,
    usedBytes: null,
    limitBytes: null,
    bufferLimitBytes: null,
    source: 'unknown',
  }
}

/**
 * Decide how a sparse run goes ahead: as asked, without guided track extension (when
 * that alone makes it fit — a run that finishes with a warning beats one that dies in
 * the worker), or not at all.
 * @param {{ guided: boolean, project: (guided: boolean) => object,
 *   decide: (peak: object) => { renderer: {safe:boolean}, worker: {safe:boolean} } }} o
 * @returns {{ peak: object, decisions: object, guided: boolean, guidedDropped: boolean,
 *   withGuidedPeak: object | null, safe: boolean }}
 */
export function planSparseRun({ guided, project, decide }) {
  // The solver's wasm memory is a ceiling of its own (wasmSolverSafe), whatever the
  // heap and device say; guided extension does not change it.
  const ok = (d, p) => d.renderer.safe && d.worker.safe && p.wasmSolverSafe !== false
  const peak = project(guided)
  const decisions = decide(peak)
  if (ok(decisions, peak) || !guided) {
    return { peak, decisions, guided, guidedDropped: false, withGuidedPeak: null, safe: ok(decisions, peak) }
  }
  const lean = project(false)
  const leanDecisions = decide(lean)
  if (ok(leanDecisions, lean)) {
    return {
      peak: lean,
      decisions: leanDecisions,
      guided: false,
      guidedDropped: true,
      withGuidedPeak: peak,
      safe: true,
    }
  }
  return { peak, decisions, guided, guidedDropped: false, withGuidedPeak: null, safe: false }
}
