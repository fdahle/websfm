// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Vegetation and buildings among the points above ground (Tools ▸ Point Cloud ▸ Classify
// points, steps 3 and 4). Pure, no Vue/Pinia/OPFS/DOM. Runs after the ground filter
// (groundFilter.js), on the points it left unclassified (class 1), with each point's
// height above the cloth.
//
// ASPRS LAS classes written here, next to the ground filter's 1, 2 and 7:
//   3 low vegetation, 4 medium vegetation, 5 high vegetation, 6 building
// Everything else above ground (cars, fences, poles, wires) stays 1.
//
// Method: rules on local geometry, the covariance features of Weinmann et al. 2015
// ("Semantic point cloud interpretation based on optimal neighborhoods, relevant
// features and efficient classifiers"), with a colour index where the cloud has
// colour. To stay linear on dense photogrammetric clouds (tens of points per square
// metre and more), the work is done on a voxel grid, not per point:
//   1. Points above ground fall into voxels of `voxel` size; each voxel keeps its
//      centroid, mean colour and the highest height above ground in it.
//   2. Each voxel's neighbourhood is the voxel centroids within `radius`. Their
//      covariance gives eigenvalues λ1 ≥ λ2 ≥ λ3 and the normal (λ3's eigenvector):
//      planarity (λ2 − λ3)/λ1 and scatter λ3/λ1. A roof or a wall is planar; a
//      canopy scatters.
//   3. Buildings: planar voxels (planarity ≥ `minPlanarity`, scatter ≤ `maxScatter`)
//      grow into segments through face-, edge- and corner-adjacent voxels whose normals
//      agree within `normalAngleDeg`. A segment whose highest voxel reaches
//      `minBuildingHeight` and whose surface (voxel count × voxel²) reaches
//      `minBuildingArea` is building, unless it is green (mean ExG above `greenExg`):
//      a hedge can be planar too.
//   4. Vegetation: the other voxels that scatter (scatter > `maxScatter`) or are green,
//      by the voxel's height above ground: up to `lowVegetationMax` low, up to
//      `mediumVegetationMax` medium, above that high.
//   5. Every point takes its voxel's class.
// The colour index is ExG = 2g − r − b on chromatic coordinates (Woebbecke et al.
// 1995); a cloud without colour (a film scan) is classified on geometry alone.
//
// Lengths are in frame units (the caller converts from metres); `hag` is per point,
// NaN where the ground filter did not classify the point.
//
// A large cloud has more voxels than a JS Map or Set holds (2^24), so the voxels are
// indexed by cellIndex.js and everything kept per voxel is a typed array.
//
// A cloud too large for one worker is classified a TILE at a time (classifyTiled.js), with
// the same result as in one piece, not a similar one:
//   - The voxels sit on the whole cloud's grid and a tile is a box of whole voxel
//     columns, so a voxel has the same points, in the same order, in every tile that
//     reads it.
//   - A voxel's class depends on voxels a few steps away (the covariance neighbourhood,
//     the roof beside a wall, the edges of a building): the tile reads them as its margin
//     (tileMargin) and keeps only its own voxels' result.
//   - One thing has no such limit: a planar segment (a long roof) can cross any number of
//     tiles, and its area, height and colour decide about all of it. So a tile first
//     reports the pieces of segments that reach its edge (surveyTile), the pieces are
//     joined over the shared voxels (joinSegments), and only then is it labelled
//     (labelTile). A wall counts where a roof is near any part of it: the tiles say so in
//     between (wallsNearRoofs).

import { eigenSym3 } from './cloudNormals.js'
import { createCellIndex } from './cellIndex.js'
import { eachChunk } from './frameChunks.js'
import { localArray, localArrays } from '../bigArray.js'
import { CLASSIFY_DEFAULTS } from '../defaults.user.js'
import { CLASSIFY_TUNING } from '../tuning.js'

const CLASS_UNCLASSIFIED = 1 // groundFilter.js: above the cloth

export const CLASS_LOW_VEGETATION = 3
export const CLASS_MEDIUM_VEGETATION = 4
export const CLASS_HIGH_VEGETATION = 5
export const CLASS_BUILDING = 6

// Excess green of one colour on chromatic coordinates, in [−1, 2].
export function excessGreen(r, g, b) {
  const s = r + g + b
  return s > 0 ? (2 * g - r - b) / s : 0
}

// A point the rules look at: above the cloth, with a height.
const isCandidate = (classes, hag, i) => classes[i] === CLASS_UNCLASSIFIED && Number.isFinite(hag[i])

// The candidates' number and box: the voxel grid starts at its corner.
//   pos  interleaved xyz (z up), or a list of chunks of it (frameChunks.js)
// → { n, minX, minY, minZ, maxX, maxY }
export function candidateBox(pos, count, classes, hag) {
  const box = { n: 0, minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity }
  eachChunk(pos, count, (c, m, first) => {
    for (let j = 0; j < m; j++) {
      if (!isCandidate(classes, hag, first + j)) continue
      const x = c[3 * j],
        y = c[3 * j + 1],
        z = c[3 * j + 2]
      if (x < box.minX) box.minX = x
      if (x > box.maxX) box.maxX = x
      if (y < box.minY) box.minY = y
      if (y > box.maxY) box.maxY = y
      if (z < box.minZ) box.minZ = z
      box.n++
    }
  })
  return box
}

/** The box of several shares of the candidates. */
export const joinBoxes = (boxes) =>
  boxes.reduce((a, b) => ({
    n: a.n + b.n,
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    minZ: Math.min(a.minZ, b.minZ),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }))

/** The voxel grid of `box` (candidateBox) at side `voxel`: columns nx × ny; a voxel's key
 *  is ix + nx·(iy + ny·iz). */
export const voxelGrid = (box, voxel) => ({
  voxel,
  minX: box.minX,
  minY: box.minY,
  minZ: box.minZ,
  nx: Math.floor((box.maxX - box.minX) / voxel) + 1,
  ny: Math.floor((box.maxY - box.minY) / voxel) + 1,
})

// A sparser cloud than the voxel (a survey at 0.5 m spacing) leaves its surfaces'
// voxels apart, so no segment could grow: the voxel doubles, up to four times its
// size, until an occupied voxel holds two points on average (a surface's voxels then
// touch), and the radius follows.
const MAX_DOUBLINGS = 2
export const voxelFits = (n, voxels, doublings) => doublings === MAX_DOUBLINGS || n >= 2 * voxels

// The neighbourhood at side `voxel`: { radius, k (voxels per search cell) }. At 2.5 voxels
// the radius falls between the lattice's distances: at exactly 2 a tilted roof's
// neighbours two voxels away count along one axis and not the other.
const neighbourhood = (opts, voxel) => {
  const radius = Math.max(opts.radius, 2.5 * voxel)
  return { radius, k: Math.max(1, Math.round(radius / voxel)) }
}

/**
 * How far around a tile its result reaches, in voxels: `trusted`, the voxels whose
 * features the tile's own voxels are compared with (a roof up to k + 1 steps from a
 * wall), and `read`, those the trusted ones' covariance sees as well.
 */
export function tileMargin(opts, voxel) {
  const { radius, k } = neighbourhood({ ...CLASSIFY_TUNING, ...opts }, voxel)
  return { trusted: k + 1, read: k + 1 + Math.floor(radius / voxel) + 1 }
}

const inBox = (b, ix, iy, margin) =>
  ix >= b.x0 - margin && ix < b.x1 + margin && iy >= b.y0 - margin && iy < b.y1 + margin

const settingsOf = (opts) => {
  const s = { ...CLASSIFY_DEFAULTS, ...CLASSIFY_TUNING }
  for (const [key, value] of Object.entries(opts)) if (value !== undefined) s[key] = value
  if (!(s.voxel > 0) || !(s.radius >= s.voxel)) throw new Error('need voxel > 0 and radius ≥ voxel')
  return s
}

// Classify the above-ground points of `classes` in place.
//   pos      interleaved xyz (z up), `count` points
//   classes  Uint8Array from the ground filter; class 1 points are candidates
//   hag      Float32Array/Float64Array height above the cloth per point
//   col      Uint8Array rgb per point, or null
//   opts     { vegetation, buildings, voxel, radius, minPlanarity, maxScatter,
//              normalAngleDeg, greenExg, lowVegetationMax, mediumVegetationMax,
//              minBuildingHeight, minBuildingArea, onProgress }
// → { counts: { low, medium, high, building }, voxels, segments, buildingSegments,
//     colour }
export function classifyAboveGround(pos, count, classes, hag, col, opts = {}) {
  const s = settingsOf(opts)
  const { onProgress = null } = opts
  const none = { counts: noCounts(), voxels: 0, segments: 0, buildingSegments: 0, colour: !!col }
  if (!s.vegetation && !s.buildings) return none
  const box = candidateBox(pos, count, classes, hag)
  if (!box.n) return none
  const points = { count, pos, hag, col, takes: (i) => isCandidate(classes, hag, i) }
  const of = localArray(Int32Array, count) // point → voxel id
  let voxels
  for (let step = 0; ; step++) {
    const grid = voxelGrid(box, s.voxel * 2 ** step)
    voxels = voxelise(points, grid, of)
    if (voxelFits(box.n, voxels.size, step)) break
  }
  const region = describeVoxels(points, voxels, of, s, null)
  onProgress?.(0.2)
  const shapes = findShapes(region, s)
  onProgress?.(0.7)
  const buildingSegments = labelVoxels(region, s, shapes)
  const counts = noCounts()
  for (let i = 0; i < count; i++) if (of[i] >= 0) takeClass(classes, i, region.label[of[i]], counts)
  onProgress?.(1)
  return {
    counts,
    voxels: voxels.size,
    voxel: voxels.grid.voxel,
    segments: shapes.segments,
    buildingSegments,
    colour: !!col,
  }
}

const noCounts = () => ({ low: 0, medium: 0, high: 0, building: 0 })

// Point `i` takes its voxel's class `c` (0: it stays as the ground filter left it).
function takeClass(classes, i, c, counts) {
  if (!c) return
  classes[i] = c
  if (c === CLASS_BUILDING) counts.building++
  else if (c === CLASS_LOW_VEGETATION) counts.low++
  else if (c === CLASS_MEDIUM_VEGETATION) counts.medium++
  else counts.high++
}

/** The log line of a finished run (classifyAboveGround's result). */
export function aboveGroundLine({ counts: c, voxels, segments, buildingSegments, colour }, { buildings, vegetation }) {
  const n = (v) => v.toLocaleString('en')
  return (
    `Classify points: ${n(voxels)} voxels above ground` +
    (buildings
      ? `; ${n(buildingSegments)} of ${n(segments)} planar segments are buildings (${n(c.building)} points)`
      : '') +
    (vegetation
      ? `; vegetation ${n(c.low)} low, ${n(c.medium)} medium, ${n(c.high)} high` +
        (colour ? '' : ' (no colour: geometry only)')
      : '')
  )
}

// ── A tile of a large cloud ───────────────────────────────────────────────────
// `points`: { count, pos, hag, col } with every candidate of the tile and its margin
// (tileMargin(opts, voxel).read) and no other point, in the cloud's order.
// `tile`: its own voxel columns { x0, x1, y0, y1 } (x1, y1 past the last; ±Infinity on
// the cloud's edge) on `grid` (voxelGrid of the whole cloud's box). Each pass makes the
// tile's voxels again, in the same order; what took the time to find, the shapes, comes
// back with the survey (`shapes`) for the later passes. Nothing stays in a worker from
// one pass to the next, so any worker can take it.

function describeTile(points, grid, tile, opts) {
  const s = settingsOf(opts)
  const of = localArray(Int32Array, points.count)
  const voxels = voxelise({ ...points, takes: () => true }, grid, of)
  return { s, of, region: describeVoxels(points, voxels, of, s, tile) }
}

/**
 * First pass. → { voxels (the tile's own), segments (planar segments that end inside the
 * tile), open: the pieces of the others { length, highest, green, upright } (of the tile's
 * own voxels), links: { key, piece } (the voxels a neighbour sees them in as well),
 * shapes (findShapes, for the later passes) }
 */
export function surveyTile(points, grid, tile, opts) {
  const { s, region } = describeTile(points, grid, tile, opts)
  let voxels = 0
  for (let v = 0; v < region.size; v++) voxels += region.own(v) ? 1 : 0
  const { segments, open, links, ...shapes } = findShapes(region, s)
  return {
    voxels,
    segments,
    open,
    links: { key: Float64Array.from(links.key), piece: Int32Array.from(links.piece) },
    shapes,
  }
}
const noPieces = () => ({ length: [], highest: [], green: [], upright: [] })

// What becomes of a planar segment.
const NOT_BUILDING = 0
const ROOF = 1
const WALL = 2 // tall and large enough, but upright: a building's only beside a roof
const ROOFED_WALL = 3

// Tall and large enough and not green: a roof, or a wall alone (a retaining wall, a noise
// barrier), which waits to see whether it meets a roof.
function verdictOf({ length, highest, green, upright }, s, voxel, colour) {
  const area = length * voxel * voxel
  const isGreen = colour && green / length > s.greenExg
  if (!(highest >= s.minBuildingHeight && area >= s.minBuildingArea && !isGreen)) return NOT_BUILDING
  return upright / length < s.wallNormalZ ? WALL : ROOF
}

/**
 * The pieces of segments of every tile (surveyTile's results), joined where two tiles hold
 * the same voxel. → { verdicts: per tile a Uint8Array over its pieces, segmentOf: per tile an
 * Int32Array of the pieces' segments, segments }
 */
export function joinSegments(surveys, opts, voxel, colour) {
  const s = settingsOf(opts)
  const starts = []
  let n = 0
  for (const t of surveys) {
    starts.push(n)
    n += t.open.length.length
  }
  const parent = Int32Array.from({ length: n }, (_, i) => i)
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const pieceAt = createCellIndex(surveys.reduce((a, t) => a + t.links.key.length, 0) / 2)
  surveys.forEach(({ links }, t) => {
    for (let j = 0; j < links.key.length; j++) {
      const piece = starts[t] + links.piece[j]
      const other = pieceAt.get(links.key[j])
      if (other === undefined) pieceAt.set(links.key[j], piece)
      else {
        const a = find(other),
          b = find(piece)
        parent[Math.max(a, b)] = Math.min(a, b)
      }
    }
  })
  const total = { length: 0, highest: -Infinity, green: 0, upright: 0 }
  const sums = Array.from({ length: n }, () => null)
  surveys.forEach(({ open }, t) => {
    for (let j = 0; j < open.length.length; j++) {
      const sum = (sums[find(starts[t] + j)] ??= { ...total })
      sum.length += open.length[j]
      sum.highest = Math.max(sum.highest, open.highest[j])
      sum.green += open.green[j]
      sum.upright += open.upright[j]
    }
  })
  const verdict = sums.map((sum) => (sum ? verdictOf(sum, s, voxel, colour) : NOT_BUILDING))
  const segmentOf = surveys.map(({ open }, t) => Int32Array.from(open.length, (_, j) => find(starts[t] + j)))
  return {
    segmentOf,
    verdicts: segmentOf.map((of) => Uint8Array.from(of, (r) => verdict[r])),
    segments: sums.filter(Boolean).length,
  }
}

/** Whether a tile has pieces of a wall whose segment needs the other tiles' word. */
export const hasOpenWalls = (verdicts) => verdicts.includes(WALL)

/** Second pass, for the tiles with open walls: which of the tile's pieces of a wall have a
 *  roof near them. → Uint8Array over its pieces */
export function wallsNearRoofs(points, grid, tile, opts, shapes, verdicts) {
  const { region } = describeTile(points, grid, tile, opts)
  const { segment, pieceOf } = shapes
  const near = nearRoofs(region, segment, segmentVerdicts(shapes, verdicts))
  const out = new Uint8Array(verdicts.length)
  for (let v = 0; v < region.size; v++) {
    const piece = segment[v] ? pieceOf[segment[v] - 1] : -1
    if (piece >= 0 && verdicts[piece] === WALL && near[v] && region.own(v)) out[piece] = 1
  }
  return out
}

/** The walls of joinSegments' `joined` that a tile found near a roof (`near`: per tile
 *  wallsNearRoofs' result, or null) are the building's; the other open walls are not. In
 *  place. → the number of segments that are buildings */
export function settleWalls({ verdicts, segmentOf }, near) {
  const roofed = new Set()
  near.forEach((pieces, t) => pieces?.forEach((yes, j) => yes && roofed.add(segmentOf[t][j])))
  const buildings = new Set()
  verdicts.forEach((list, t) => {
    for (let j = 0; j < list.length; j++) {
      if (list[j] === WALL) list[j] = roofed.has(segmentOf[t][j]) ? ROOFED_WALL : NOT_BUILDING
      if (list[j] !== NOT_BUILDING) buildings.add(segmentOf[t][j])
    }
  })
  return buildings.size
}

/** Last pass: `take(i, class)` for the tile's own points (`i` in `points`) that get one.
 *  `verdicts`: the tile's, settled. → { buildingSegments (of those that end inside the
 *  tile) } */
export function labelTile(points, grid, tile, opts, shapes, verdicts, take) {
  const { s, of, region } = describeTile(points, grid, tile, opts)
  const buildingSegments = labelVoxels(region, s, shapes, verdicts)
  for (let i = 0; i < points.count; i++) {
    const v = of[i]
    if (region.label[v] && region.own(v)) take(i, region.label[v])
  }
  return { buildingSegments }
}

// ── The voxels ────────────────────────────────────────────────────────────────

// The occupied voxels of the points that `takes` admits, on `grid`: `index` maps a
// voxel's key to its id, `of` takes each point's id (−1 for the others), `size` counts
// them.
function voxelise({ count, pos, takes }, grid, of) {
  const { voxel, minX, minY, minZ, nx, ny } = grid
  const index = createCellIndex()
  let size = 0
  for (let i = 0; i < count; i++) {
    if (!takes(i)) {
      of[i] = -1
      continue
    }
    const ix = Math.floor((pos[3 * i] - minX) / voxel),
      iy = Math.floor((pos[3 * i + 1] - minY) / voxel),
      iz = Math.floor((pos[3 * i + 2] - minZ) / voxel)
    const key = ix + nx * (iy + ny * iz)
    let v = index.get(key)
    if (v === undefined) {
      v = size++
      index.set(key, v)
    }
    of[i] = v
  }
  return { grid, index, size }
}

// What a voxel sums up of its points, in one row of `sums`: the points of a cloud come in
// any order, so a step from one to the next is a step to another place in memory, and one
// row is one cache line where a column for each sum would be eight.
const ROW = 8
const RED = 3 // 0–2 the centroid (from the grid's corner), 3–5 the colour's sums
const POINTS = 6
const TOP = 7 // the highest height above ground

// What the rules read of each voxel (step 1 of the method): its cell, `sums`, colour index,
// and the room for its class. `tile` (null: the whole cloud) says which voxels are its own,
// which it can trust, and which a neighbour sees as well.
function describeVoxels({ count, pos, hag, col }, { grid, index, size: nv }, of, s, tile) {
  const { voxel, minX, minY, minZ } = grid
  const [sums, cell, exg, label, queue, queue2] = localArrays([
    [Float64Array, ROW * nv],
    [Int32Array, 3 * nv],
    [Float32Array, nv],
    [Uint8Array, nv], // 0 none, else the LAS class
    [Int32Array, nv], // the work lists of the walks over the voxel grid
    [Int32Array, nv],
  ])
  for (let i = 0; i < count; i++) {
    const v = of[i]
    if (v < 0) continue
    const x = pos[3 * i] - minX,
      y = pos[3 * i + 1] - minY,
      z = pos[3 * i + 2] - minZ
    const o = ROW * v
    if (!sums[o + POINTS]) {
      cell[3 * v] = Math.floor(x / voxel)
      cell[3 * v + 1] = Math.floor(y / voxel)
      cell[3 * v + 2] = Math.floor(z / voxel)
      sums[o + TOP] = hag[i]
    } else if (hag[i] > sums[o + TOP]) sums[o + TOP] = hag[i]
    sums[o] += x
    sums[o + 1] += y
    sums[o + 2] += z
    if (col) {
      sums[o + RED] += col[3 * i]
      sums[o + RED + 1] += col[3 * i + 1]
      sums[o + RED + 2] += col[3 * i + 2]
    }
    sums[o + POINTS]++
  }
  for (let v = 0; v < nv; v++) {
    const o = ROW * v
    for (let k = 0; k < 3; k++) sums[o + k] /= sums[o + POINTS]
    if (col) exg[v] = excessGreen(sums[o + RED], sums[o + RED + 1], sums[o + RED + 2])
  }
  const near = tile ? tileMargin(s, voxel).trusted : 0
  const inside = (margin) => (v) => inBox(tile, cell[3 * v], cell[3 * v + 1], margin)
  // A neighbour's margin reaches in from each edge as far as this tile's own reaches out.
  const inner = tile ? inside(-near) : null
  return {
    grid,
    index,
    size: nv,
    k: neighbourhood(s, voxel).k,
    colour: !!col,
    sums,
    cell,
    exg,
    label,
    queue,
    queue2,
    own: tile ? inside(0) : () => true,
    trusted: tile ? inside(near) : () => true,
    linked: tile ? (v) => !inner(v) : () => false,
  }
}

// A voxel's shape, in `flags`.
const PLANAR = 1 // its neighbourhood is a plane
const SCATTERED = 2 // it scatters, or is too sparse to say

// Step 2 of the method, and the planar segments of step 3: what the rules find out about
// the voxels' neighbourhoods, which takes most of the time. → { flags: Uint8Array (above),
// and growSegments' result }
function findShapes(region, s) {
  const { size: nv } = region
  const { flags, nrm } = measure(region, s)
  const none = { segment: new Int32Array(0), pieceOf: new Int32Array(0), verdictOf: new Uint8Array(0) }
  if (!s.buildings) return { flags, ...none, segments: 0, open: noPieces(), links: { key: [], piece: [] } }
  return { flags, ...growSegments(region, s, new Int32Array(nv), flags, nrm) }
}

// The covariance features over the voxel centroids within `radius`: { flags, nrm }.
function measure({ grid, size: nv, sums, cell, trusted }, s) {
  const { voxel, nx, ny } = grid
  const { minPlanarity, maxScatter } = s
  // A search grid of `radius` cells: a voxel's neighbours are in its cell and the 26
  // around it.
  const { radius, k } = neighbourhood(s, voxel)
  const sx = Math.floor(nx / k) + 1,
    sy = Math.floor((ny - 1) / k) + 1
  const sKey = (a, b, c) => a + sx * (b + sy * c)
  // Each search cell's voxels: members[start[s] … start[s + 1]], in voxel order.
  const sIndex = createCellIndex() // search-cell key → search cell
  const cellOf = localArray(Int32Array, nv)
  let cells = 0
  for (let v = 0; v < nv; v++) {
    const key = sKey(Math.floor(cell[3 * v] / k), Math.floor(cell[3 * v + 1] / k), Math.floor(cell[3 * v + 2] / k))
    let s = sIndex.get(key)
    if (s === undefined) {
      s = cells++
      sIndex.set(key, s)
    }
    cellOf[v] = s
  }
  const [start, filled, members] = localArrays([
    [Int32Array, cells + 1],
    [Int32Array, cells],
    [Int32Array, nv],
  ])
  for (let v = 0; v < nv; v++) start[cellOf[v] + 1]++
  for (let s = 0; s < cells; s++) start[s + 1] += start[s]
  for (let v = 0; v < nv; v++) {
    const s = cellOf[v]
    members[start[s] + filled[s]++] = v
  }
  const flags = new Uint8Array(nv)
  const nrm = localArray(Float32Array, 3 * nv)
  const eig = new Float64Array(12)
  const r2 = radius * radius
  for (let v = 0; v < nv; v++) {
    if (!trusted(v)) continue // read for the others' neighbourhoods only
    const a = Math.floor(cell[3 * v] / k),
      b = Math.floor(cell[3 * v + 1] / k),
      c = Math.floor(cell[3 * v + 2] / k)
    const x = sums[ROW * v],
      y = sums[ROW * v + 1],
      z = sums[ROW * v + 2]
    let m = 0,
      mx = 0,
      my = 0,
      mz = 0,
      xx = 0,
      xy = 0,
      xz = 0,
      yy = 0,
      yz = 0,
      zz = 0
    for (let dc = -1; dc <= 1; dc++)
      for (let db = -1; db <= 1; db++)
        for (let da = -1; da <= 1; da++) {
          const s = sIndex.get(sKey(a + da, b + db, c + dc))
          if (s === undefined) continue
          for (let j = start[s]; j < start[s + 1]; j++) {
            const o = ROW * members[j]
            const dx = sums[o] - x,
              dy = sums[o + 1] - y,
              dz = sums[o + 2] - z
            if (dx * dx + dy * dy + dz * dz > r2) continue
            m++
            mx += dx
            my += dy
            mz += dz
            xx += dx * dx
            xy += dx * dy
            xz += dx * dz
            yy += dy * dy
            yz += dy * dz
            zz += dz * dz
          }
        }
    if (m < 5) {
      flags[v] = SCATTERED // too sparse to say: reads as scatter, never as a plane
      continue
    }
    mx /= m
    my /= m
    mz /= m
    eigenSym3(
      xx / m - mx * mx,
      xy / m - mx * my,
      xz / m - mx * mz,
      yy / m - my * my,
      yz / m - my * mz,
      zz / m - mz * mz,
      eig,
    )
    const l3 = Math.max(0, eig[0]),
      l2 = Math.max(0, eig[1]),
      l1 = Math.max(eig[2], 1e-30)
    if ((l2 - l3) / l1 >= minPlanarity && l3 / l1 <= maxScatter) flags[v] |= PLANAR
    if (Math.fround(l3 / l1) > maxScatter) flags[v] |= SCATTERED
    nrm[3 * v] = eig[3]
    nrm[3 * v + 1] = eig[4]
    nrm[3 * v + 2] = eig[5]
  }
  return { flags, nrm }
}

const keyAt = ({ nx, ny }, ix, iy, iz) => ix + nx * (iy + ny * iz)

// The voxels at most `steps` voxel steps (face, edge or corner) from a voxel that `seed`
// admits, moving only through voxels `allow` admits.
function within(region, seed, steps, allow) {
  const { size: nv, cell, index, grid, queue, queue2 } = region
  const { nx, ny } = grid
  const out = new Uint8Array(nv)
  let front = queue,
    next = queue2,
    size = 0
  for (let v = 0; v < nv; v++)
    if (seed(v)) {
      out[v] = 1
      front[size++] = v
    }
  for (let step = 0; step < steps && size; step++) {
    let found = 0
    for (let f = 0; f < size; f++) {
      const v = front[f]
      const ix = cell[3 * v],
        iy = cell[3 * v + 1],
        iz = cell[3 * v + 2]
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const jx = ix + dx,
              jy = iy + dy
            if (jx < 0 || jy < 0 || jx >= nx || jy >= ny || iz + dz < 0) continue
            const w = index.get(keyAt(grid, jx, jy, iz + dz))
            if (w === undefined || out[w] || !allow(w)) continue
            out[w] = 1
            next[found++] = w
          }
    }
    ;[front, next] = [next, front]
    size = found
  }
  return out
}

// Planar voxels grown into segments. A segment with a voxel that another tile sees is a
// PIECE of one: its number (in the order found) stands for it until the pieces are joined.
// → { segment: per voxel its segment's number + 1 (0: none), and per segment `pieceOf`
// (−1: a whole one) and `verdictOf` (a whole one's); segments: the whole ones; open, links:
// the pieces (surveyTile) }
function growSegments(region, s, segment, flags, nrm) {
  const { size: nv, cell, index, grid, sums, exg, colour, own, linked } = region
  const { nx, ny, voxel } = grid
  const cosMax = Math.cos((s.normalAngleDeg * Math.PI) / 180)
  const stack = region.queue
  const members = region.queue2 // the current segment's voxels
  const pieceOf = [],
    verdicts = []
  const open = noPieces()
  const links = { key: [], piece: [] }
  for (let s0 = 0; s0 < nv; s0++) {
    if (!(flags[s0] & PLANAR) || segment[s0]) continue
    const id = pieceOf.length + 1
    segment[s0] = id
    stack[0] = s0
    let pending = 1,
      size = 0,
      shared = false
    const sum = { length: 0, highest: -Infinity, green: 0, upright: 0 }
    while (pending) {
      const v = stack[--pending]
      members[size++] = v
      if (linked(v)) shared = true
      if (own(v)) {
        sum.length++
        sum.highest = Math.max(sum.highest, sums[ROW * v + TOP])
        sum.green += exg[v]
        sum.upright += Math.abs(nrm[3 * v + 2])
      }
      const ix = cell[3 * v],
        iy = cell[3 * v + 1],
        iz = cell[3 * v + 2]
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy && !dz) continue
            const jx = ix + dx,
              jy = iy + dy
            if (jx < 0 || jy < 0 || jx >= nx || jy >= ny || iz + dz < 0) continue
            const w = index.get(keyAt(grid, jx, jy, iz + dz))
            if (w === undefined || segment[w] || !(flags[w] & PLANAR)) continue
            const dot = nrm[3 * v] * nrm[3 * w] + nrm[3 * v + 1] * nrm[3 * w + 1] + nrm[3 * v + 2] * nrm[3 * w + 2]
            if (Math.abs(dot) < cosMax) continue
            segment[w] = id
            stack[pending++] = w
          }
    }
    if (!shared) {
      pieceOf.push(-1)
      verdicts.push(verdictOf(sum, s, voxel, colour))
      continue
    }
    const piece = open.length.length
    pieceOf.push(piece)
    verdicts.push(NOT_BUILDING)
    for (const key of Object.keys(open)) open[key].push(sum[key])
    for (let j = 0; j < size; j++) {
      const v = members[j]
      if (!linked(v)) continue
      links.key.push(keyAt(grid, cell[3 * v], cell[3 * v + 1], cell[3 * v + 2]))
      links.piece.push(piece)
    }
  }
  return {
    segment,
    pieceOf: Int32Array.from(pieceOf),
    verdictOf: Uint8Array.from(verdicts),
    segments: pieceOf.length - open.length.length,
    open,
    links,
  }
}

// What became of each segment of a region: its own verdict, or its piece's.
const segmentVerdicts = ({ pieceOf, verdictOf }, pieces) =>
  verdictOf.map((own, j) => (pieceOf[j] < 0 ? own : (pieces?.[pieceOf[j]] ?? NOT_BUILDING)))

// The voxels where a wall belongs to the roof beside it: within `radius` of one.
const nearRoofs = (region, segment, verdicts) =>
  within(
    region,
    (v) => segment[v] > 0 && verdicts[segment[v] - 1] === ROOF,
    region.k + 1,
    () => true,
  )

// Steps 3 and 4 of the method: every voxel's class into `region.label`, from its shape
// (findShapes). `pieces`: what became of the region's pieces of segments (a tile), or
// null. → the number of whole segments that are buildings
function labelVoxels(region, s, { flags, segment, pieceOf, verdictOf }, pieces = null) {
  const { size: nv, k, colour, sums, exg, label } = region
  let buildingSegments = 0
  if (s.buildings) {
    const verdicts = segmentVerdicts({ pieceOf, verdictOf }, pieces)
    if (verdicts.includes(WALL)) {
      const near = nearRoofs(region, segment, verdicts)
      const roofed = new Uint8Array(verdicts.length)
      for (let v = 0; v < nv; v++) if (segment[v] && near[v]) roofed[segment[v] - 1] = 1
      for (let j = 0; j < verdicts.length; j++)
        if (verdicts[j] === WALL) verdicts[j] = roofed[j] ? ROOFED_WALL : NOT_BUILDING
    }
    for (let j = 0; j < verdicts.length; j++) if (pieceOf[j] < 0 && verdicts[j] !== NOT_BUILDING) buildingSegments++
    for (let v = 0; v < nv; v++) if (segment[v] && verdicts[segment[v] - 1] !== NOT_BUILDING) label[v] = CLASS_BUILDING
    // A building's edges and corners see two planes within `radius`, so they are not
    // planar themselves: the segments take the voxels up to `radius` around them that
    // are not green.
    const edge = within(
      region,
      (v) => label[v] === CLASS_BUILDING,
      k,
      (w) => !(colour && exg[w] > s.greenExg),
    )
    for (let v = 0; v < nv; v++) if (edge[v]) label[v] = CLASS_BUILDING
  }

  // Vegetation: what scatters or is green, by height. Scatter within `radius` of a plane
  // is the edge of something built (a car, a wall too small to be a building), not
  // vegetation; green is vegetation anywhere, and a colour clearly not green (a red car, a
  // blue tarpaulin) never.
  if (s.vegetation) {
    const nearPlane = within(
      region,
      (v) => flags[v] & PLANAR,
      k,
      () => true,
    )
    for (let v = 0; v < nv; v++) {
      if (label[v]) continue
      const green = colour && exg[v] > s.greenExg
      if (colour && exg[v] < -s.greenExg) continue
      if (!(green || (flags[v] & SCATTERED && !nearPlane[v]))) continue
      const top = sums[ROW * v + TOP]
      label[v] =
        top <= s.lowVegetationMax
          ? CLASS_LOW_VEGETATION
          : top <= s.mediumVegetationMax
            ? CLASS_MEDIUM_VEGETATION
            : CLASS_HIGH_VEGETATION
    }
  }
  return buildingSegments
}
