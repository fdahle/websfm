// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Classify Points for a cloud too large for one worker (groundFilter.js and
// pointClasses.js on one): the same result, with the points read where they are and the
// work spread over the pool.
//
// One worker needs about CLASSIFY_BYTES_PER_POINT for every point, in arrays that a page
// cannot post past 2 GiB each, beside a copy of the whole cloud. Here every worker reads
// the cloud's own arrays in shared memory and writes its points' classes into two more
// (5 bytes a point), and holds one tile at a time:
//   1. One worker lays the cloth. It is one simulation over the whole cloud, of at most
//      four million particles, and it reads the points a chunk at a time.
//   2. Every worker labels a share of the points against that cloth. There are no tiles
//      here, and so no edge between two cloths.
//   3. The points above ground are listed per tile, each tile with a margin that its rules
//      look into, and the tiles go through the class rules one at a time on any worker.
//      Planar segments that cross tiles are joined in between (pointClasses.js says why
//      that gives the class of the cloud in one piece).
//
// `classifyInTiles` runs on the page; the steps (CLASSIFY_STEPS) run in the workers, and
// `run(step, input, { worker })` takes one there. Pure: a test runs them in place.

import { msg } from '../i18n/msg.js'
import { pluralize } from '../textFormat.js'
import { progressShare } from '../runSteps.js'
import { sharedArray, sharedArrays } from '../bigArray.js'
import { planTiles } from '../lod/transform.js'
import { frameFromSpec, describeFrame } from './frameSpec.js'
import { framedChunks, eachChunk } from './frameChunks.js'
import { fromSfmPacked } from './projection.js'
import { pointView } from './pointView.ts'
import { classifiedBounds, filterOptions, groundLines, labelAgainstCloth, layCloth } from './groundFilter.js'
import {
  aboveGroundLine,
  candidateBox,
  hasOpenWalls,
  joinBoxes,
  joinSegments,
  labelTile,
  settleWalls,
  surveyTile,
  tileMargin,
  voxelFits,
  voxelGrid,
  wallsNearRoofs,
} from './pointClasses.js'

/** What one worker holds per point: the copy it is sent (27 B with colour and normals),
 *  the frame positions (24), heights, classes and voxels, and about 50 of voxels. */
export const CLASSIFY_BYTES_PER_POINT = 110
// What a tile holds per point: its positions, heights and colours (31 B), its voxel ids,
// and the voxels of a sparse cloud (one per two points).
const TILE_BYTES_PER_POINT = 140
const MIN_TILE_POINTS = 1_000_000
const MAX_TILE_POINTS = 6_000_000
// The points are counted on a grid of at most this many cells a side to plan the tiles.
const PLAN_CELLS = 512

/** Points per tile, margin included, for `workers` with half of `budgetBytes` between them. */
export const tilePointsFor = (budgetBytes, workers) =>
  Math.max(MIN_TILE_POINTS, Math.min(MAX_TILE_POINTS, Math.floor(budgetBytes / 2 / workers / TILE_BYTES_PER_POINT)))

// ── Worker side ───────────────────────────────────────────────────────────────

// The points [from, to) of the cloud in its frame, chunk by chunk.
const framedShare = ({ cloud, frame, from, to }) =>
  framedChunks(cloud.pos.subarray(3 * from, 3 * to), to - from, frame && frameFromSpec(frame))

// The dense core reads the points three times (dem.js coreExtent), the cloth twice.
const CLOTH_READS = { core: 5, all: 2 }
const READ_SHARE = 0.3

// Lay the cloth. `frame`, `cameras`: the settings' (a local frame is derived from the
// cameras and the points once, here, and handed on resolved).
function cloth({ cloud, frame, cameras = [], extent, options }, { onLog, onProgress }) {
  const { count, pos } = cloud
  const own = frame ? frameFromSpec(frame, cameras, pointView(cloud)) : null
  const total = Math.ceil(count / 2 ** 18) * CLOTH_READS[extent]
  let read = 0
  const chunks = framedChunks(pos, count, own, {
    chunkPoints: 2 ** 18,
    onChunk: () => onProgress(READ_SHARE * Math.min(1, ++read / total)),
  })
  const bounds = classifiedBounds(chunks, count, extent, onLog)
  const laid = layCloth(chunks, count, {
    ...options,
    bounds,
    onLog,
    onProgress: (f) => onProgress(READ_SHARE + (1 - READ_SHARE) * f),
  })
  return { frame: own && describeFrame(own, frame), bounds, laid }
}

// Classes and heights of a share of the points, and the box of those above ground.
function heights({ cloud, frame, from, to, laid, bounds, classThreshold }) {
  const chunks = framedShare({ cloud, frame, from, to })
  const classes = cloud.classes.subarray(from, to),
    hag = cloud.hag.subarray(from, to)
  const counts = labelAgainstCloth(chunks, to - from, laid, { classes, hag, classThreshold, bounds })
  return { counts, box: candidateBox(chunks, to - from, classes, hag) }
}

// `fn(ix, iy, i)` for each point above ground of a share: its voxel column, its number.
function eachAbove({ cloud, frame, from, to, grid }, fn) {
  const { voxel, minX, minY } = grid
  eachChunk(framedShare({ cloud, frame, from, to }), to - from, (c, n, first) => {
    for (let j = 0; j < n; j++) {
      const i = from + first + j
      if (cloud.classes[i] !== 1 || !Number.isFinite(cloud.hag[i])) continue
      fn(Math.floor((c[3 * j] - minX) / voxel), Math.floor((c[3 * j + 1] - minY) / voxel), i)
    }
  })
}

// Points above ground per cell of the planning grid (`cell` voxels a side).
function density(input) {
  const { grid, cell } = input
  const across = Math.ceil(grid.nx / cell)
  const n = new Uint32Array(across * Math.ceil(grid.ny / cell))
  eachAbove(input, (ix, iy) => n[Math.floor(iy / cell) * across + Math.floor(ix / cell)]++)
  return n
}

// `fn(tile, i)` for each point above ground of a share and each tile that reads it.
function eachReader(input, fn) {
  const { grid, cell, tiles, margin } = input
  const across = Math.ceil(grid.nx / cell),
    down = Math.ceil(grid.ny / cell)
  // The tiles that may read a point of each cell of the planning grid.
  const readers = Array.from({ length: across * down }, () => [])
  tiles.forEach((t, k) => {
    const at = (v, side) => Math.min(side - 1, Math.max(0, Math.floor(v / cell)))
    for (let r = at(t.y0 - margin, down); r <= at(t.y1 + margin, down); r++)
      for (let c = at(t.x0 - margin, across); c <= at(t.x1 + margin, across); c++) readers[r * across + c].push(k)
  })
  eachAbove(input, (ix, iy, i) => {
    for (const k of readers[Math.floor(iy / cell) * across + Math.floor(ix / cell)]) {
      const t = tiles[k]
      if (ix >= t.x0 - margin && ix < t.x1 + margin && iy >= t.y0 - margin && iy < t.y1 + margin) fn(k, i)
    }
  })
}

// How many points of a share each tile reads.
function tally(input) {
  const n = new Float64Array(input.tiles.length)
  eachReader(input, (k) => n[k]++)
  return n
}

// The numbers of a share's points into `list`, each tile's from its place in `at` on.
function fill(input) {
  const { list } = input
  const at = Float64Array.from(input.at)
  eachReader(input, (k, i) => {
    list[at[k]++] = i
  })
}

// A tile's points in the frame, in the cloud's order.
function tilePoints({ cloud, frame, idx }) {
  const count = idx.length
  const pos = new Float64Array(3 * count),
    hag = new Float32Array(count),
    col = cloud.col ? new Uint8Array(3 * count) : null
  for (let j = 0; j < count; j++) {
    const i = idx[j]
    for (let k = 0; k < 3; k++) {
      pos[3 * j + k] = cloud.pos[3 * i + k]
      if (col) col[3 * j + k] = cloud.col[3 * i + k]
    }
    hag[j] = cloud.hag[i]
  }
  if (frame) fromSfmPacked(frameFromSpec(frame), pos, pos, count)
  return { count, pos, hag, col }
}

const survey = (input) => surveyTile(tilePoints(input), input.grid, input.tile, input.options)
const walls = (input) =>
  wallsNearRoofs(tilePoints(input), input.grid, input.tile, input.options, input.shapes, input.verdicts)
function classes(input) {
  const { cloud, idx, grid, tile, options, shapes, verdicts } = input
  const counts = new Float64Array(8)
  const { buildingSegments } = labelTile(tilePoints(input), grid, tile, options, shapes, verdicts, (j, c) => {
    cloud.classes[idx[j]] = c
    counts[c]++
  })
  return { buildingSegments, counts }
}

// Heights above ground in metres, once the rules have read them in frame units.
function metres({ cloud, from, to, metresPerUnit }) {
  const { hag } = cloud
  for (let i = from; i < to; i++) hag[i] *= metresPerUnit
}

/** The steps of a tiled run, by name: (input, { onLog, onProgress }) → plain data. */
export const CLASSIFY_STEPS = { cloth, heights, density, tally, fill, survey, walls, classes, metres }

// ── Page side ─────────────────────────────────────────────────────────────────

// `job(k, worker)` for k in [0, n), each worker taking the next until none is left. The
// first failure (a Cancel among them) stops the others from taking more. → the results
async function overPool(n, workers, job) {
  const out = new Array(n)
  let next = 0,
    failed = false
  await Promise.all(
    Array.from({ length: Math.min(workers, n) }, async (_, worker) => {
      try {
        while (!failed && next < n) {
          const k = next++
          out[k] = await job(k, worker)
        }
      } catch (err) {
        failed = true
        throw err
      }
    }),
  )
  return out
}

// The bar's parts: the cloth is most of the time on a large site, the class rules' passes
// over the tiles on a dense one. A guess.
const SHARES = { cloth: 0.4, heights: 0.1, list: 0.1, survey: 0.2, label: 0.2 }

/**
 * Classify a resident cloud over the pool.
 *   cloud     { count, pos, col? }: shared arrays (core/bigArray.js), or the workers copy them
 *   settings  classifyCloudGround's options, and `frame`, `cameras` (frameSpec.js)
 *   run(step, input, { worker, onLog, onProgress })  a step of CLASSIFY_STEPS on a worker
 *   workers, tilePoints
 * → { classes: Uint8Array, heightAboveGround: Float32Array (shared), counts, aboveGround?,
 *     tiles } or null when no point lies in the classified extent
 */
export async function classifyInTiles(
  source,
  settings,
  { run, workers, tilePoints: perTile = MAX_TILE_POINTS, onLog = () => {}, onProgress = () => {} },
) {
  const { count } = source
  const { metresPerUnit, ground, above } = filterOptions(settings)
  let barAt = 0
  // A part of the bar: (done, total) of its jobs, or a fraction of one.
  const part = (name, label) => {
    const bar = progressShare(onProgress, barAt, SHARES[name])
    barAt += SHARES[name]
    return (done, total) => bar(done, total, label, done / total)
  }

  const [hag, classes] = sharedArrays(
    [
      [Float32Array, count],
      [Uint8Array, count],
    ],
    { minBytes: 0 },
  )
  const cloud = { count, pos: source.pos, col: source.col ?? null, hag, classes }
  // `step` over equal shares of the points, one per worker.
  const overShares = (step, input, bar = () => {}) => {
    let done = 0
    return overPool(workers, workers, async (k, worker) => {
      const from = Math.floor((count * k) / workers),
        to = Math.floor((count * (k + 1)) / workers)
      const r = await run(step, { cloud, from, to, ...input(k) }, { worker })
      bar(++done, workers)
      return r
    })
  }

  // 1. The cloth.
  const clothBar = part('cloth', msg('progress.label.cloth'))
  const { frame, bounds, laid } = await run(
    'cloth',
    {
      cloud: { count, pos: source.pos },
      frame: settings.frame ?? null,
      cameras: settings.cameras ?? [],
      extent: settings.extent ?? 'core',
      options: ground,
    },
    { worker: 0, onLog, onProgress: (f) => clothBar(f, 1) },
  )
  if (!laid) return null

  // 2. Classes and heights against it.
  const tilesLabel = msg('progress.label.classifyingTiles')
  const shares = await overShares(
    'heights',
    () => ({ frame, laid, bounds, classThreshold: ground.classThreshold }),
    part('heights', tilesLabel),
  )
  const counts = { ground: 0, unclassified: 0, low: 0, never: 0 }
  for (const s of shares) for (const key of Object.keys(counts)) counts[key] += s.counts[key]
  for (const line of groundLines(laid, counts)) onLog(line)
  const box = joinBoxes(shares.map((s) => s.box))

  let aboveGround = null,
    tiles = []
  if (above && box.n) {
    ;({ aboveGround, tiles } = await classifyAbove())
    onLog(aboveGroundLine(aboveGround, above))
  }
  if (metresPerUnit !== 1) await overShares('metres', () => ({ metresPerUnit }))
  onProgress(1, 1, tilesLabel, 1)
  return {
    classes,
    heightAboveGround: hag,
    counts,
    tiles: tiles.length,
    ...(aboveGround ? { aboveGround } : {}),
  }

  // 3. The class rules, tile by tile.
  async function classifyAbove() {
    const listBar = part('list', tilesLabel),
      surveyBar = part('survey', tilesLabel),
      labelBar = part('label', tilesLabel)
    let grid, plan, surveys
    for (let step = 0; ; step++) {
      grid = voxelGrid(box, above.voxel * 2 ** step)
      plan = await listTiles(grid, step ? () => {} : listBar)
      surveys = await overTiles('survey', plan, () => ({}), step ? () => {} : surveyBar)
      const voxels = surveys.reduce((a, s) => a + s.voxels, 0)
      if (voxelFits(box.n, voxels, step)) break
    }
    const joined = joinSegments(surveys, above, grid.voxel, !!cloud.col)
    const found = (k) => ({ shapes: surveys[k].shapes, verdicts: joined.verdicts[k] })
    // Only a tile with a piece of an open wall has anything to say about it.
    const asked = joined.verdicts.map(hasOpenWalls)
    const near = await overTiles('walls', plan, found, undefined, asked)
    let buildingSegments = settleWalls(joined, near)
    const done = await overTiles('classes', plan, found, labelBar)
    const byClass = { low: 0, medium: 0, high: 0, building: 0 }
    for (const d of done) {
      buildingSegments += d.buildingSegments
      byClass.low += d.counts[3]
      byClass.medium += d.counts[4]
      byClass.high += d.counts[5]
      byClass.building += d.counts[6]
    }
    return {
      tiles: plan.tiles,
      aboveGround: {
        counts: byClass,
        voxels: surveys.reduce((a, s) => a + s.voxels, 0),
        voxel: grid.voxel,
        segments: joined.segments + surveys.reduce((a, s) => a + s.segments, 0),
        buildingSegments,
        colour: !!cloud.col,
      },
    }
  }

  // The tiles for voxels of this size, and each one's points: `list[start[k] … start[k + 1])`.
  async function listTiles(grid, bar) {
    const { nx, ny } = grid
    const cell = Math.max(1, Math.ceil(Math.max(nx, ny) / PLAN_CELLS))
    const across = Math.ceil(nx / cell)
    const margin = tileMargin(above, grid.voxel).read
    const cells = await overShares('density', () => ({ frame, grid, cell }))
    const feet = []
    for (let j = 0; j < cells[0].length; j++) {
      const n = cells.reduce((a, c) => a + c[j], 0)
      if (n) feet.push([(j % across) * cell, Math.floor(j / across) * cell, cell, cell, n])
    }
    bar(1, 3)
    const tiles = planTiles(
      { bounds: { min: [0, 0], max: [nx, ny] }, points: box.n },
      { tilePoints: perTile, halo: margin, align: cell, feet },
    ).map(({ core }) => ({ x0: core.min[0], x1: core.max[0], y0: core.min[1], y1: core.max[1] }))
    const input = { frame, grid, cell, margin, tiles }
    const tallies = await overShares('tally', () => input)
    bar(2, 3)
    // A tile's points stay in the cloud's order: the shares follow each other in its list.
    const start = [0]
    const at = tallies.map(() => new Float64Array(tiles.length))
    tiles.forEach((_, k) => {
      let next = start[k]
      tallies.forEach((n, w) => {
        at[w][k] = next
        next += n[k]
      })
      start.push(next)
    })
    const list = sharedArray(Uint32Array, start.at(-1), { minBytes: 0 })
    await overShares('fill', (w) => ({ ...input, list, at: at[w] }))
    bar(3, 3)
    onLog(
      `Classify points: ${box.n.toLocaleString('en')} points above ground in ${pluralize(tiles.length, 'tile')} of ` +
        `${+(grid.voxel * metresPerUnit).toPrecision(3)} m voxels, on ${pluralize(workers, 'worker')}`,
    )
    return { grid, tiles, start, list }
  }

  function overTiles(step, { grid, tiles, start, list }, input, bar = () => {}, asked = null) {
    let done = 0
    return overPool(tiles.length, workers, async (k, worker) => {
      if (asked && !asked[k]) return null
      const r = await run(
        step,
        { cloud, frame, grid, options: above, tile: tiles[k], idx: list.subarray(start[k], start[k + 1]), ...input(k) },
        { worker },
      )
      bar(++done, tiles.length)
      return r
    })
  }
}
