// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Ground classification by cloth simulation (Tools ▸ Point Cloud ▸ Classify
// ground). Pure, no Vue/Pinia/OPFS/DOM — plain data in, plain data out, side
// effects via the injected `onLog` / `onProgress`.
//
// Why it exists: a DEM bins every point, so it is a DSM (roofs, canopy). A bare-
// earth DTM needs to know which points are ground. This labels them with the
// ASPRS LAS classes, so the result is also what GIS tools expect on export:
//   0 never classified (outside the classified extent)
//   1 unclassified     (above the cloth: vegetation, buildings, objects)
//   2 ground           (within `classThreshold` of the cloth)
//   7 low point        (more than `classThreshold` below the cloth: noise)
//
// Method: CSF, Zhang et al. 2016, "An Easy-to-Use Airborne LiDAR Data Filtering
// Method Based on Cloth Simulation". The paper drops a cloth onto the cloud turned
// upside down. Here the cloud stays upright and the cloth rises from beneath it,
// which is the same simulation mirrored in z:
//   1. A grid of particles (spacing `clothResolution`) starts below the lowest
//      point. Each cell's collision height H is the lowest point in it (after a
//      despike of isolated one-cell dips, so a single low outlier does not pin
//      the cloth); cells without points take the nearest measured cell's H.
//   2. Each iteration moves every free particle up under constant "gravity"
//      (Verlet with damping), then pulls it towards its spring neighbours: the
//      8 around it and the 8 two steps away (the reference implementation's
//      structural, shear and bending springs). Two free particles each move
//      ½(1 − 0.4^r) of their height difference, a free one beside a pinned one
//      1 − 0.7^r of it, for rigidness r — the reference code's lookup tables,
//      which are r repeated moves of 0.3. Only the vertical moves (the paper's
//      simplification).
//   3. A particle that reaches H is set to H and pinned. The run stops when no
//      free particle moved more than `convergence`, or after `maxIterations`.
//   4. Optional slope post-processing: pinning spreads from pinned particles to
//      free neighbours whose collision height differs from theirs by less than
//      `slopeThreshold` — continuous ground — so a stiff cloth that settled below
//      a steep flank is pulled onto it. Walls are larger steps and stop it.
//   5. Each point compares its height with the cloth (bilinear between particle
//      centres) and takes its class from the difference.
//
// Units: everything is in frame units and must be metres for the defaults to
// mean anything; the caller refuses model units. Positions are interleaved xyz in
// the PRODUCT FRAME (z = up), as `dem.js` stageDemPoints produces them.
//
// Dense-scale invariant: typed arrays only, no per-point objects; the input is
// never mutated. Cost is O(points) for the cell heights and the classification,
// plus O(particles · iterations) for the cloth (16 springs per particle).
//
// The cloth is one simulation over the whole cloud, whatever its size: it needs the
// points only for the lowest one in each cell (layCloth), and once it lies, each point's
// class is a matter of that point and the cloth alone (labelAgainstCloth). So a cloud
// too large to stage is read in chunks, its points are labelled in shares by several
// workers, and nothing depends on where a share ends (classifyTiled.js).

import { coreExtent } from './dem.js'
import { eachChunk } from './frameChunks.js'
import { fromSfmPacked } from './projection.js'
import { classifyAboveGround, aboveGroundLine } from './pointClasses.js'
import { CLASSIFY_DEFAULTS } from '../defaults.user.js'
import { CLASSIFY_TUNING } from '../tuning.js'
import { fillArray } from '../bigArray.js'

export const CLASS_NEVER = 0
export const CLASS_UNCLASSIFIED = 1
export const CLASS_GROUND = 2
export const CLASS_LOW_POINT = 7

// Verlet constants from the reference implementation (CSF, Cloth.h/Particle.h),
// expressed per iteration: displacement from gravity per step² (in metres, so a
// frame in feet simulates the same cloth) and the share of the previous step's
// velocity lost each step.
const GRAVITY_STEP = 0.2 * 0.65 * 0.65
const DAMPING = 0.01
// The cloth starts this far (m) below the lowest collision height, so every
// particle moves before any can pin.
const START_DEPTH = 1

// Bounds-checked defaults; `classifyGround` documents each option.
export const GROUND_FILTER_LIMITS = {
  minResolution: 1e-6,
  // Particle cap: the cloth's working memory is ~40 B per particle, and its time
  // grows linearly with the particle count. Above this the resolution is coarsened
  // (and the log says so) rather than running for minutes.
  maxParticles: 4_000_000,
}

// Whether a point takes part: finite, and inside `bounds` where there are any.
const takesPart = (x, y, z, bounds) =>
  Number.isFinite(x) &&
  Number.isFinite(y) &&
  Number.isFinite(z) &&
  !(bounds && (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY))

// The extent of the points that take part, and their number.
function usedExtent(pos, count, bounds) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    n = 0
  eachChunk(pos, count, (c, m) => {
    for (let i = 0; i < m; i++) {
      const x = c[i * 3],
        y = c[i * 3 + 1]
      if (!takesPart(x, y, c[i * 3 + 2], bounds)) continue
      n++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  })
  return { minX, maxX, minY, maxY, n }
}

// Heights of the lowest point per cell, NaN where none fell. Returns Float64Array.
function lowestPerCell(pos, count, grid, bounds) {
  const { width, height, x0, y0, res } = grid
  const H = fillArray(new Float64Array(width * height), NaN)
  eachChunk(pos, count, (chunk, m) => {
    for (let i = 0; i < m; i++) {
      const x = chunk[i * 3],
        y = chunk[i * 3 + 1],
        z = chunk[i * 3 + 2]
      if (!takesPart(x, y, z, bounds)) continue
      const c = Math.floor((x - x0) / res + 0.5),
        r = Math.floor((y0 - y) / res + 0.5)
      if (c < 0 || c >= width || r < 0 || r >= height) continue
      const k = r * width + c
      if (!(H[k] <= z)) H[k] = z
    }
  })
  return H
}

// Raise isolated dips: a cell more than `threshold` below all but at most one of
// its measured 8-neighbours (at least 5 of them) goes to their median. A single
// point of below-ground noise sets its cell's minimum, and a pinned particle
// there would hold the cloth down around it. A cell beside a roof is not
// isolated (the ground cells along the wall are as low as it is), and a pit
// wider than two cells keeps its low neighbours, so both survive. Reads a copy,
// so the result does not depend on scan order.
function despike(H, width, height, threshold) {
  const src = Float64Array.from(H)
  const nb = new Float64Array(8)
  let raised = 0
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const k = r * width + c
      const h = src[k]
      if (Number.isNaN(h)) continue
      let n = 0,
        near = 0
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr
        if (rr < 0 || rr >= height) continue
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc
          if ((dr === 0 && dc === 0) || cc < 0 || cc >= width) continue
          const v = src[rr * width + cc]
          if (Number.isNaN(v)) continue
          nb[n++] = v
          if (v - h <= threshold) near++
        }
      }
      if (n < 5 || near > 1) continue
      const sorted = nb.subarray(0, n).sort()
      H[k] = n & 1 ? sorted[n >> 1] : 0.5 * (sorted[(n >> 1) - 1] + sorted[n >> 1])
      raised++
    }
  }
  return raised
}

// Fill NaN cells with the value of the nearest measured cell (multi-source BFS
// over 4-neighbours, so "nearest" is in grid steps). Returns a Uint8Array marking
// the measured cells.
function fillNearest(H, width, height) {
  const n = width * height
  const measured = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0,
    tail = 0
  for (let k = 0; k < n; k++) {
    if (!Number.isNaN(H[k])) {
      measured[k] = 1
      queue[tail++] = k
    }
  }
  const seen = Uint8Array.from(measured)
  while (head < tail) {
    const k = queue[head++]
    const r = (k / width) | 0,
      c = k - r * width
    const visit = (j) => {
      if (!seen[j]) {
        seen[j] = 1
        H[j] = H[k]
        queue[tail++] = j
      }
    }
    if (c > 0) visit(k - 1)
    if (c < width - 1) visit(k + 1)
    if (r > 0) visit(k - width)
    if (r < height - 1) visit(k + width)
  }
  return measured
}

// Spring neighbours of a particle, as (dc, dr) offsets: the 8 around it and
// the 8 two steps away.
const SPRINGS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [2, 0],
  [-2, 0],
  [0, 2],
  [0, -2],
  [2, 2],
  [-2, -2],
  [2, -2],
  [-2, 2],
]
const SPRING_DC = Int8Array.from(SPRINGS, ([dc]) => dc)
const SPRING_DR = Int8Array.from(SPRINGS, ([, dr]) => dr)

// Run the cloth. Mutates nothing it was given; returns the particle heights and
// how the run ended.
function simulateCloth(H, width, height, opts, onProgress) {
  const { rigidness, maxIterations, convergence, metresPerUnit } = opts
  const gravityStep = GRAVITY_STEP / metresPerUnit
  const n = width * height
  let hMin = Infinity
  for (let k = 0; k < n; k++) if (H[k] < hMin) hMin = H[k]
  const z = fillArray(new Float64Array(n), hMin - START_DEPTH / metresPerUnit)
  const zOld = Float64Array.from(z)
  const pinned = new Uint8Array(n)
  const offsets = Int32Array.from({ length: 16 }, (_, k) => SPRING_DR[k] * width + SPRING_DC[k])
  const moveBoth = 0.5 * (1 - 0.4 ** rigidness)
  const moveOne = 1 - 0.7 ** rigidness
  let iterations = 0,
    converged = false,
    pinnedCount = 0

  for (let it = 0; it < maxIterations; it++) {
    iterations = it + 1
    // Gravity (pushes up: the cloth rises from beneath the cloud).
    for (let k = 0; k < n; k++) {
      if (pinned[k]) continue
      const cur = z[k]
      z[k] = cur + (cur - zOld[k]) * (1 - DAMPING) + gravityStep
      zOld[k] = cur
    }
    // Springs, visited from both ends like the reference implementation, in a
    // fixed row-major order so a run is reproducible.
    for (let r = 0; r < height; r++) {
      const innerRow = r >= 2 && r < height - 2
      for (let c = 0; c < width; c++) {
        const a = r * width + c
        const pa = pinned[a]
        // Two cells from every edge, all 16 neighbours exist: no bounds tests (the
        // same springs in the same order, so the same cloth).
        const inner = innerRow && c >= 2 && c < width - 2
        for (let s = 0; s < 16; s++) {
          let b
          if (inner) b = a + offsets[s]
          else {
            const cc = c + SPRING_DC[s],
              rr = r + SPRING_DR[s]
            if (cc < 0 || cc >= width || rr < 0 || rr >= height) continue
            b = rr * width + cc
          }
          const pb = pinned[b]
          if (pa && pb) continue
          const d = z[b] - z[a]
          if (!pa && !pb) {
            z[a] += moveBoth * d
            z[b] -= moveBoth * d
          } else if (!pa) z[a] += moveOne * d
          else z[b] -= moveOne * d
        }
      }
    }
    // Collision, and the largest move of any particle still free.
    let maxMove = 0
    for (let k = 0; k < n; k++) {
      if (pinned[k]) continue
      if (z[k] >= H[k]) {
        z[k] = H[k]
        zOld[k] = H[k]
        pinned[k] = 1
        pinnedCount++
        continue
      }
      const move = Math.abs(z[k] - zOld[k])
      if (move > maxMove) maxMove = move
    }
    onProgress?.(iterations / maxIterations)
    // The first iterations accelerate from rest, so only test once moving.
    if (pinnedCount === n || (it > 2 && maxMove < convergence)) {
      converged = true
      break
    }
  }
  return { z, pinned, iterations, converged }
}

// Slope post-processing (the paper's §2.4): a stiff cloth settles below steep
// ground, because its springs hold it near the first cells it pinned. Pinning is
// spread from pinned particles to free 4-neighbours along CONTINUOUS terrain:
// where the two cells' collision heights differ by less than `threshold`, the
// free particle is moved onto its own H and pinned, and the search continues
// from it. A wall or a roof edge is a step larger than that, so it stops there.
// Only measured cells qualify (a filled cell's H is a copy of a neighbour's).
// Returns the number of particles moved.
function snapSlopes(z, pinned, H, measured, width, height, threshold) {
  const n = width * height
  const queue = new Int32Array(n)
  let head = 0,
    tail = 0,
    snapped = 0
  for (let k = 0; k < n; k++) if (pinned[k] && measured[k]) queue[tail++] = k
  while (head < tail) {
    const k = queue[head++]
    const r = (k / width) | 0,
      c = k - r * width
    const visit = (j) => {
      if (pinned[j] || !measured[j] || Math.abs(H[j] - H[k]) >= threshold) return
      z[j] = H[j]
      pinned[j] = 1
      queue[tail++] = j
      snapped++
    }
    if (c > 0) visit(k - 1)
    if (c < width - 1) visit(k + 1)
    if (r > 0) visit(k - width)
    if (r < height - 1) visit(k + width)
  }
  return snapped
}

// Lay the cloth over a cloud: everything of classifyGround before a point gets a class.
// `pos` (interleaved xyz, or a list of chunks of it: frameChunks.js) is read in order,
// twice. `opts` as classifyGround's. → null when no point takes part, else
//   { grid: { width, height, res, x0, y0 }, z: Float64Array (the particles' heights),
//     n (points that take part), iterations, converged, pinned, snapped, despiked }
export function layCloth(pos, count, opts = {}) {
  const {
    clothResolution = 1,
    rigidness = 2,
    classThreshold = 0.5,
    slopeSmoothing = true,
    slopeThreshold = 0.3,
    maxIterations = 500,
    convergence = 0.005,
    despikeThreshold = 1,
    bounds = null,
    maxParticles = GROUND_FILTER_LIMITS.maxParticles,
    metresPerUnit = 1,
    unitLabel = 'm',
    onLog = null,
    onProgress = null,
  } = opts
  if (!(classThreshold > 0)) throw new Error('classThreshold must be > 0')
  if (!(clothResolution > 0)) throw new Error('clothResolution must be > 0')
  if (!(rigidness >= 1 && rigidness <= 3)) throw new Error('rigidness must be 1, 2 or 3')

  const { minX, maxX, minY, maxY, n } = usedExtent(pos, count, bounds)
  if (n === 0) return null

  const spanX = Math.max(maxX - minX, 0),
    spanY = Math.max(maxY - minY, 0)
  let res = Math.max(clothResolution, GROUND_FILTER_LIMITS.minResolution)
  // Enough particles that every point lies within half a cell of one.
  const dims = (s) => [Math.floor(spanX / s + 0.5) + 1, Math.floor(spanY / s + 0.5) + 1]
  let [width, height] = dims(res)
  if (width * height > maxParticles) {
    const asked = res
    res = Math.sqrt(((spanX + res) * (spanY + res)) / maxParticles) * 1.01
    ;[width, height] = dims(res)
    while (width * height > maxParticles) {
      res *= 1.05
      ;[width, height] = dims(res)
    }
    onLog?.(
      `Ground filter: cloth resolution ${asked.toPrecision(3)} ${unitLabel} would need more than ` +
        `${maxParticles.toLocaleString('en')} particles; using ${res.toPrecision(3)} ${unitLabel}`,
    )
  }
  // Particle (c, r) sits at (x0 + c·res, y0 − r·res), the top-left one on the
  // extent's corner, and owns the cell of width `res` centred on it. Indices are
  // taken relative to that corner, so survey-sized coordinates round the same as
  // small ones.
  const grid = { width, height, res, x0: minX, y0: maxY }
  onLog?.(
    `Ground filter: ${n.toLocaleString('en')} points, cloth ${width}×${height} at ` +
      `${res.toPrecision(3)} ${unitLabel}, rigidness ${rigidness}, ` +
      `class threshold ${+classThreshold.toPrecision(3)} ${unitLabel}`,
  )

  const H = lowestPerCell(pos, count, grid, bounds)
  const despiked = despikeThreshold > 0 ? despike(H, width, height, despikeThreshold) : 0
  const measured = fillNearest(H, width, height)

  const sim = simulateCloth(
    H,
    width,
    height,
    { rigidness, maxIterations, convergence, metresPerUnit },
    onProgress ? (f) => onProgress(0.9 * f) : null,
  )
  const snapped = slopeSmoothing ? snapSlopes(sim.z, sim.pinned, H, measured, width, height, slopeThreshold) : 0
  let pinned = 0
  for (let k = 0; k < sim.pinned.length; k++) pinned += sim.pinned[k]
  return { grid, z: sim.z, n, iterations: sim.iterations, converged: sim.converged, pinned, snapped, despiked }
}

// Label points against a laid cloth (layCloth), bilinear between particle centres:
// `classes` (Uint8Array) and, where given, `hag` (Float32Array, the height above the cloth;
// NaN for a point that takes no part) are written for the `count` points of `pos`. A
// point's result is its own, so the points of a cloud can be labelled in shares.
// → { ground, unclassified, low, never }
export function labelAgainstCloth(pos, count, cloth, { classes, hag = null, classThreshold = 0.5, bounds = null }) {
  const { z } = cloth
  const { width, height, res, x0, y0 } = cloth.grid
  const counts = { ground: 0, unclassified: 0, low: 0, never: 0 }
  eachChunk(pos, count, (c, n, first) => {
    for (let j = 0; j < n; j++) {
      const i = first + j
      const x = c[j * 3],
        y = c[j * 3 + 1],
        h = c[j * 3 + 2]
      if (!takesPart(x, y, h, bounds)) {
        classes[i] = CLASS_NEVER
        if (hag) hag[i] = NaN
        counts.never++
        continue
      }
      const fx = (x - x0) / res
      const fy = (y0 - y) / res
      const c0 = Math.min(width - 1, Math.max(0, Math.floor(fx)))
      const r0 = Math.min(height - 1, Math.max(0, Math.floor(fy)))
      const c1 = Math.min(width - 1, c0 + 1),
        r1 = Math.min(height - 1, r0 + 1)
      const tx = Math.min(1, Math.max(0, fx - c0)),
        ty = Math.min(1, Math.max(0, fy - r0))
      const top = z[r0 * width + c0] * (1 - tx) + z[r0 * width + c1] * tx
      const bot = z[r1 * width + c0] * (1 - tx) + z[r1 * width + c1] * tx
      const d = h - (top * (1 - ty) + bot * ty)
      if (hag) hag[i] = d
      if (d > classThreshold) {
        classes[i] = CLASS_UNCLASSIFIED
        counts.unclassified++
      } else if (d < -classThreshold) {
        classes[i] = CLASS_LOW_POINT
        counts.low++
      } else {
        classes[i] = CLASS_GROUND
        counts.ground++
      }
    }
  })
  return counts
}

// The log lines of a finished ground filter: how the cloth ended, and the classes.
export function groundLines({ grid, iterations, converged, pinned, snapped, despiked }, counts) {
  return [
    `Ground filter: ${converged ? 'converged' : 'stopped'} after ${iterations} iterations; ` +
      `${pinned.toLocaleString('en')} of ${(grid.width * grid.height).toLocaleString('en')} particles on the cloud` +
      `${snapped ? ` (${snapped.toLocaleString('en')} snapped on slopes)` : ''}` +
      `${despiked ? `, ${despiked.toLocaleString('en')} isolated low cells raised` : ''}`,
    `Ground filter: ${counts.ground.toLocaleString('en')} ground, ${counts.unclassified.toLocaleString('en')} above ground, ` +
      `${counts.low.toLocaleString('en')} low points${counts.never ? `, ${counts.never.toLocaleString('en')} outside the extent` : ''}`,
  ]
}

// Classify the points of a cloud as ground / above ground / low noise.
//   pos   — interleaved xyz in the product frame (z up, metres), Float32/64Array
//   count — number of points
//   opts:
//     clothResolution — particle spacing (m). Coarser spans wider buildings and
//                       misses smaller ground detail; coarsened to `maxParticles`.
//     rigidness       — spring stiffness: 1 steep terrain, 2 rolling relief,
//                       3 flat (stiffest; spans the widest buildings)
//     classThreshold  — max distance from the cloth (m) for a ground point
//     slopeSmoothing  — pin free particles onto steep ground (step 4 above)
//     slopeThreshold  — (m) largest height step between neighbouring cells that
//                       still counts as continuous ground
//     maxIterations, convergence — stopping rule (convergence in m per iteration)
//     metresPerUnit   — metres per frame unit, for the simulation's own constants
//     unitLabel       — the frame unit's name for the log ('m')
//     despikeThreshold — (m) raise single-cell dips deeper than this; 0 = off
//     bounds          — { minX, minY, maxX, maxY }: classify only inside (the
//                       DEM's dense core); points outside stay class 0
//     heights         — also return each point's height above the cloth (`hag`)
// Returns { classes: Uint8Array(count), counts: { ground, unclassified, low,
//   never }, cloth: { width, height, originX, originY, res, z: Float32Array },
//   iterations, converged, pinned, snapped, despiked, hag? (Float32Array, NaN outside
//   the classified extent) }, or null when no point lies in the bounds.
export function classifyGround(pos, count, opts = {}) {
  const { classThreshold = 0.5, bounds = null, heights = false, onLog = null, onProgress = null } = opts
  const laid = layCloth(pos, count, opts)
  if (!laid) return null
  const classes = new Uint8Array(count)
  const hag = heights ? new Float32Array(count) : null
  const counts = labelAgainstCloth(pos, count, laid, { classes, hag, classThreshold, bounds })
  onProgress?.(1)
  for (const line of groundLines(laid, counts)) onLog?.(line)

  const { iterations, converged, pinned, snapped, despiked } = laid
  const { width, height, res, x0, y0 } = laid.grid
  return {
    classes,
    counts,
    cloth: { width, height, originX: x0 - res / 2, originY: y0 + res / 2, res, z: Float32Array.from(laid.z) },
    iterations,
    converged,
    pinned,
    snapped,
    despiked,
    ...(hag ? { hag } : {}),
  }
}

// The bounds Classify Points covers ('core': the DEM's dense core; 'all': null, no
// bounds), said in the log when some points lie outside. `pos` in the frame.
export function classifiedBounds(pos, count, extent, onLog = null) {
  const bounds = extent === 'core' ? coreExtent(pos, count) : null
  if (bounds && bounds.inside < count) {
    onLog?.(
      `Ground filter: classifying the cloud's dense core; ${(count - bounds.inside).toLocaleString('en')} ` +
        'points outside it stay never classified (class 0)',
    )
  }
  return bounds
}

// Classify Points' settings, in metres, as the options of the two filters in frame units:
//   { metresPerUnit, ground: classifyGround's lengths and labels,
//     above: classifyAboveGround's, or null for ground only }
export function filterOptions(opts = {}) {
  const { metresPerUnit = 1, aboveGround = null } = opts
  if (!(metresPerUnit > 0)) throw new Error('metresPerUnit must be > 0')
  // Lengths are set in metres and the simulation runs in frame units.
  const toUnits = (m) => m / metresPerUnit
  const ground = {
    rigidness: opts.rigidness,
    slopeSmoothing: opts.slopeSmoothing,
    maxIterations: opts.maxIterations,
    maxParticles: opts.maxParticles,
    clothResolution: toUnits(opts.clothResolution ?? 1),
    classThreshold: toUnits(opts.classThreshold ?? 0.5),
    slopeThreshold: toUnits(opts.slopeThreshold ?? 0.3),
    convergence: toUnits(opts.convergence ?? 0.005),
    despikeThreshold: toUnits(opts.despikeThreshold ?? 1),
    metresPerUnit,
    unitLabel: metresPerUnit === 1 ? 'm' : (opts.unitLabel ?? 'units'),
  }
  if (!(aboveGround && (aboveGround.vegetation || aboveGround.buildings))) return { metresPerUnit, ground, above: null }
  const a = { ...CLASSIFY_TUNING, ...CLASSIFY_DEFAULTS, ...aboveGround }
  return {
    metresPerUnit,
    ground,
    above: {
      ...a,
      voxel: toUnits(a.voxel),
      radius: toUnits(a.radius),
      lowVegetationMax: toUnits(a.lowVegetationMax),
      mediumVegetationMax: toUnits(a.mediumVegetationMax),
      minBuildingHeight: toUnits(a.minBuildingHeight),
      minBuildingArea: a.minBuildingArea / (metresPerUnit * metresPerUnit),
    },
  }
}

// Classify a dense cloud ({ count, pos }, SfM or file coordinates) in a product
// frame: the Tools ▸ Classify ground entry point.
//   frame — a projection frame (frameSpec.js frameFromSpec) whose z is up, or null
//           for a cloud whose own z is already up (an imported survey cloud)
//   opts  — classifyGround's options in METRES, plus:
//     metresPerUnit — metres per frame unit (a georeference in US feet: 0.3048)
//     extent        — 'core' (the DEM's dense core, dem.js coreExtent) | 'all'
//     budgetBytes   — memory budget for the staged frame positions (24 B/point)
//     aboveGround   — vegetation and buildings among the points above the cloth
//                     (pointClasses.js classifyAboveGround's options, lengths in
//                     metres), or null for ground only
// Returns classifyGround's result (null when no point is usable), with
// `heightAboveGround` (Float32Array, metres above the cloth per point, NaN outside the
// classified extent) and `aboveGround` (classifyAboveGround's result) when it ran.
export function classifyCloudGround(cloud, frame, opts = {}) {
  const { extent = 'core', budgetBytes = Infinity, onLog = null, onProgress = null } = opts
  const { metresPerUnit, ground, above: aboveOptions } = filterOptions(opts)
  const { count, pos } = cloud
  // The staged frame positions (24 B a point) and the heights above ground (4 B).
  const bytes = count * 28
  if (bytes > budgetBytes) {
    throw new Error(
      `Ground filter needs ${Math.ceil(bytes / 2 ** 20).toLocaleString('en')} MiB for ${count.toLocaleString('en')} ` +
        'points, over the memory budget (Settings ▸ Compute); raise the budget or subsample the cloud',
    )
  }
  const framed = frame ? fromSfmPacked(frame, pos, new Float64Array(count * 3), count) : pos
  const bounds = classifiedBounds(framed, count, extent, onLog)
  const result = classifyGround(framed, count, { ...ground, bounds, onLog, onProgress, heights: true })
  if (!result) return result
  // Height above ground in metres, whatever the frame's unit: a point attribute. The
  // class rules read it first, in frame units; then the one array is scaled in place.
  const heightAboveGround = result.hag
  delete result.hag
  const toMetres = () => {
    if (metresPerUnit !== 1) for (let i = 0; i < count; i++) heightAboveGround[i] *= metresPerUnit
  }
  if (!aboveOptions) {
    toMetres()
    return { ...result, heightAboveGround }
  }
  const above = classifyAboveGround(framed, count, result.classes, heightAboveGround, cloud.col ?? null, aboveOptions)
  onLog?.(aboveGroundLine(above, aboveOptions))
  toMetres()
  return { ...result, heightAboveGround, aboveGround: above }
}
