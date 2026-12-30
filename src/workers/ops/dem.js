// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// DEM ops: build a DEM (whole or in blocks) from a cloud, a mesh or a plane, and its
// preview. Product helpers shared with the ortho and the DEM tools are in products.js.

import { pointView } from '../../core/products/pointView.ts'
import { fromSfmPacked } from '../../core/products/projection.js'
import { hillshadeRgba } from '../../core/products/colormap.js'
import { demRenderOptions } from '../../core/products/productStyle.js'
import { rasterToPng } from '../rasterPreview.js'
import {
  rasterizeDem,
  demGeometry,
  binDemBlocks,
  rasterizeDemBlock,
  fillEnclosedGaps,
  createSupportOverview,
} from '../../core/products/dem.js'
import { DEM_DEFAULTS } from '../../core/defaults.user.js'
import { isSharedArray } from '../../core/bigArray.js'
import {
  createCogBuilder,
  geoKeysForEpsg,
  crsTagInfo,
  planCogFromTiles,
  demGdalMetadata,
} from '../../core/products/geotiff.js'
import { DEM_PLANE_MAX, DEM_TILE, demAutoMaxSide } from '../../core/products/rasterSize.js'
import { DEFAULT_BUDGET_BYTES, formatBytes } from '../../core/dense/memBudget.js'
import { unitName as frameUnitName } from '../../core/products/unitName.js'
import { pluralize } from '../../core/textFormat.js'
import { createBlockProgress } from '../../utils/blockProgress.js'
import { deflateTile } from '../deflateTile.js'
import { MAX_ORTHO_SIDE, rebuildFrame, frameDescriptor, productBounds } from './productsShared.js'
import { msg, userError } from '../../core/i18n/msg.js'

// A DEM past DEM_PLANE_MAX is built in blocks of this side.
const DEM_BLOCK = 2048

export function makeDemOps() {
  // Colourise + hillshade a DEM height grid to a PNG data URL for the preview.
  // The pixel math is shared with the imported reference-DEM preview
  // (core/products/colormap.js `hillshadeRgba`) so the two look identical.
  async function demPreviewPng(grid, style = null) {
    return rasterToPng(hillshadeRgba(grid, demRenderOptions(style, grid)), grid.width, grid.height)
  }

  // Products ▸ DEM ▸ Symbology… — re-bake the preview PNG from the stored heights in
  // a new style ({ grid: { width, height, data, mask, gsd, zMin, zMax }, style }).
  // The plane arrives as a copy; only the PNG comes back.
  async function demPreview([input]) {
    return { result: { previewBlob: await demPreviewPng(input.grid, input.style) } }
  }

  // Build a DEM: transform the (dense) points into the chosen frame, rasterise a
  // height grid, and bake a hillshaded preview. Pure compute lives in
  // core/{projection,georef,dem}.js. Returns the grid (+ its frame descriptor so
  // the ortho pass reuses the exact same frame). settings.previews false: no preview
  // picture (websfm-core, which may have no canvas to draw it on).
  async function generateDem([input], { emit }) {
    const { points, cameras = [], frame: frameSpec, settings = {} } = input
    const camMap = new Map(cameras.map((c) => [c.uuid, { R: c.R, t: c.t, K: c.K }]))
    emit('progress', [0, 1, msg('progress.label.projecting')])
    const view = pointView(points)
    const frame = rebuildFrame(frameSpec, camMap, view)

    // Project every point into the frame (z = height), in place: `pos` is one buffer
    // or, for a cloud past one buffer's wall, chunks (core/bufferLimit.js posChunks).
    const pos = points.pos ?? new Float64Array(view.length * 3)
    const chunks = Array.isArray(pos) ? pos : [pos]
    if (points.pos) {
      // Packed points: each chunk through the frame's batched map (projection.js
      // fromSfmPacked), the same numbers without an array per point.
      let left = view.length
      for (const c of chunks) {
        const n = Math.min(left, c.length / 3)
        fromSfmPacked(frame, c, c, n)
        left -= n
        if (!left) break
      }
    } else {
      let ci = 0,
        i = 0
      for (const p of view) {
        const projected = frame.fromSfm(p)
        if (i >= chunks[ci].length) {
          ci++
          i = 0
        }
        const c = chunks[ci]
        c[i++] = projected[0]
        c[i++] = projected[1]
        c[i++] = projected[2]
      }
    }
    // Packed, so the grid's passes run over the buffers (dem.js demGeometry).
    const framed = { pos, count: view.length }

    emit('progress', [0, 1, msg('progress.label.rasterGrid')])
    // The staged points stay alive through the rasterise, so the grid gets what
    // the budget leaves after them.
    const posBytes = chunks.reduce((n, c) => n + c.byteLength, 0)
    const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes - posBytes : undefined
    const unitName = frameUnitName(frame.unit)
    // A DEM of the ground class alone is the bare-earth DTM; say so in the log.
    const label = settings.points === 'ground' ? 'DTM' : 'DEM'
    const bounds = productBounds(pos, view.length, settings.extent, label, unitName, emit)
    // Past one plane (SAT-3): a grid of more than DEM_PLANE_MAX cells a side is built
    // block by block into a Float32 COG, and the record's plane is its ≤ 4,096 overview.
    // Auto (≈ one point per cell) goes up to demAutoMaxSide, a chosen GSD or long side
    // up to the raster cap (rasterSize.js demGridFor, as the dialog's readout).
    const chosen = settings.gsd > 0 || settings.longSide > 1 // a cell size or a long side in px
    const full = demGeometry(framed, { ...settings, bounds, maxGrid: chosen ? MAX_ORTHO_SIDE : demAutoMaxSide() })
    if (full && Math.max(full.width, full.height) > DEM_PLANE_MAX) {
      return generateDemBlocks({
        pos,
        count: view.length,
        full,
        frame,
        frameSpec,
        settings,
        bounds,
        label,
        emit,
        chosen,
      })
    }
    const grid = rasterizeDem(framed, { ...settings, bounds, memBudgetBytes: budget })
    if (!grid) throw userError(msg('error.demNoGrid', { label }))
    if (settings.aggregate && grid.aggregate !== settings.aggregate)
      emit?.('log', [
        `${label}: each cell takes the mean, not the median: the median's per-point buffer does not fit in memory`,
        'warn',
        'Products',
      ])

    // A rebuild keeps the previous DEM's symbology (an automatic range follows the new
    // heights; a manual one is the user's and stays).
    const previewBlob = settings.previews === false ? null : await demPreviewPng(grid, settings.style)
    const unitLabel = frameUnitName(frame.unit)
    emit('log', [
      `${label}: ${grid.width}×${grid.height} @ ${grid.gsd.toPrecision(3)} ${unitLabel}/px, ` +
        `z ${grid.zMin.toPrecision(4)}–${grid.zMax.toPrecision(4)}, ` +
        `${grid.count} measured + ${grid.filled} filled cells` +
        `${grid.holesFilled ? ` (${grid.holesFilled} in enclosed gaps)` : ''} (${frame.crs}` +
        // A local frame's vertical is an estimate; say which camera signal set it.
        `${frame.crs === 'local' && frame.source ? `, up from ${frame.source}` : ''})`,
      'info',
      'Products',
    ])
    emit('progress', [1, 1, msg('progress.label.done')])

    const result = {
      width: grid.width,
      height: grid.height,
      gsd: grid.gsd,
      originX: grid.originX,
      originY: grid.originY,
      data: grid.data,
      mask: grid.mask,
      support: grid.support,
      zMin: grid.zMin,
      zMax: grid.zMax,
      count: grid.count,
      filled: grid.filled,
      holesFilled: grid.holesFilled,
      frame: frameDescriptor(frame, frameSpec),
      crs: frame.crs,
      unit: frame.unit,
      previewBlob,
      ...(settings.style && { style: settings.style }),
    }
    return { result, transfer: [grid.data.buffer, grid.mask.buffer, grid.support.buffer] }
  }

  // A DEM whose grid is past DEM_PLANE_MAX on a side: its blocks (core/products/dem.js
  // binDemBlocks, rasterizeDemBlock) feed a Float32 COG (NaN = nodata), so no full plane
  // exists. The record's `data` / `mask` / `gsd` are the COG's first overview of
  // ≤ DEM_PLANE_MAX, which every plane reader keeps using; `cog` + `fullWidth` /
  // `fullHeight` / `fullGsd` are the DEM.
  // With settings.demShares > 1 and the points in shared memory, the blocks are built on
  // other workers (demBlocks) and come back here (demCogAdd, demFinish): this answers
  // `{ split }` with what they need, and keeps the writer in `demSession`.
  async function generateDemBlocks({ pos, count, full, frame, frameSpec, settings, bounds, label, emit, chosen }) {
    const unit = frameUnitName(frame.unit)
    // The grid is capped at MAX_ORTHO_SIDE a side, an Auto one at demAutoMaxSide
    // (demGeometry grows the cell to fit); past 4 GiB the stored COG is a BigTIFF.
    // Coarsened never silently.
    const geom = full
    if (geom.gsd > full.requestedGsd * (1 + 1e-6)) {
      const cap = chosen ? MAX_ORTHO_SIDE : demAutoMaxSide()
      emit('log', [
        chosen
          ? `${label}: ${full.requestedGsd.toPrecision(3)} ${unit}/px would need more than ` +
            `${cap.toLocaleString('en')} cells a side; built at ${geom.gsd.toPrecision(3)} ${unit}/px`
          : `${label}: Auto — one point per cell (${full.requestedGsd.toPrecision(3)} ${unit}/px) would need more ` +
            `than ${cap.toLocaleString('en')} cells a side; built at ${geom.gsd.toPrecision(3)} ${unit}/px ` +
            `(set a GSD for a finer one)`,
        chosen ? 'warn' : 'info',
        'Products',
      ])
    }
    const session = startDemSession({ geom, frame, frameSpec, settings, label, unit })
    const opts = {
      aggregate: settings.aggregate,
      fillMethod: settings.fillMethod,
      fillRadius: settings.fillRadius,
      bounds,
      blockSize: DEM_BLOCK,
    }
    // The plan's lists in shared memory where the points are (other workers may read them).
    const plan = binDemBlocks(pos, count, geom, { ...opts, shared: isSharedArray(Array.isArray(pos) ? pos[0] : pos) })
    const nBlocks = plan.nbx * plan.nby
    const workers = demWorkerCount({ pos, plan, settings, nBlocks })
    if (workers > 1) {
      session.workers = workers
      demSession = session
      emit('log', [
        `${label}: ${pluralize(nBlocks, 'block')} of ${DEM_BLOCK}² on ${pluralize(workers, 'worker')}`,
        'info',
        'Products',
      ])
      const blockOpts = { aggregate: opts.aggregate, fillMethod: opts.fillMethod, fillRadius: opts.fillRadius }
      return { result: { split: { plan, geom: geomOnly(geom), opts: blockOpts, nBlocks, workers } } }
    }
    const blockProgress = createBlockProgress(nBlocks, { prefix: `${label}: ` })
    emit('progress', [0, 1, msg('progress.label.rasterGridAt', { at: blockProgress.label() })])
    for (let k = 0; k < nBlocks; k++) {
      await session.add(rasterizeDemBlock(pos, plan, geom, k, opts))
      const line = blockProgress.finished()
      if (line) emit('log', [line, 'info', 'Products'])
      emit('progress', [
        k + 1,
        nBlocks,
        msg('progress.label.rasterGridAt', { at: blockProgress.label() }),
        (0.95 * (k + 1)) / nBlocks,
      ])
    }
    return finishDemSession(session, emit)
  }

  // The grid without its points (demGeometry's `points` is an iterable: not posted).
  const geomOnly = ({ points: _p, ...g }) => g

  // How many workers build a split DEM's blocks: the pool's offer (settings.demShares),
  // no more than there are blocks, each with the working memory of its largest window
  // out of what the budget leaves beside the points. Points that are not in shared
  // memory (a page that is not cross-origin isolated) would be copied into every worker:
  // those stay on this one, as a pool of two does.
  function demWorkerCount({ pos, plan, settings, nBlocks }) {
    const offer = Math.min(settings.demShares ?? 1, nBlocks)
    const chunks = Array.isArray(pos) ? pos : [pos]
    if (offer < 2 || !chunks.every(isSharedArray) || !isSharedArray(plan.order)) return 1
    const { nbx, nby, blockSize: B, halo, start, edgeStart } = plan
    let maxPts = 0
    for (let k = 0; k < nBlocks; k++) {
      const bx = k % nbx,
        by = Math.floor(k / nbx)
      let n = start[k + 1] - start[k]
      for (let ny = Math.max(0, by - 1); ny <= Math.min(nby - 1, by + 1); ny++)
        for (let nx = Math.max(0, bx - 1); nx <= Math.min(nbx - 1, bx + 1); nx++) {
          const j = ny * nbx + nx
          if (j !== k) n += edgeStart[j + 1] - edgeStart[j]
        }
      maxPts = Math.max(maxPts, n)
    }
    // A window's planes as rasterizeDem counts them (24 B a cell), the median's cell table
    // and one Float64 a point, and the block's core sent back (5 B a cell).
    const cells = (B + 2 * halo) ** 2
    const median = (settings.aggregate ?? DEM_DEFAULTS.aggregate) === 'median'
    const perWorker = cells * 24 + (median ? cells * 4 + maxPts * 8 : 0) + B * B * 5
    const held = chunks.reduce((n, c) => n + c.byteLength, 0) + plan.order.byteLength + plan.edge.byteLength
    const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
    return Math.max(1, Math.min(offer, Math.floor((budget - held) / perWorker)))
  }

  // A tiled DEM's writer: the COG, the support overview and the totals of the blocks added.
  function startDemSession({ geom, frame, frameSpec, settings, label, unit }) {
    const tags = crsTagInfo({ crs: frame.crs, unit: frame.unit })
    const builder = createCogBuilder(
      {
        width: geom.width,
        height: geom.height,
        tileSize: DEM_TILE,
        ArrayType: Float32Array,
        samples: [{ bits: 32, format: 3 }],
        photometric: 1,
        gdalNoData: 'nan',
        // The heights' unit and statistics, so GIS software styles the file at once.
        gdalMetadata: (stats) => demGdalMetadata({ stats, unit: tags.geographic ? 'm' : frame.unit }),
        pixelScale: [geom.gsd, geom.gsd, 0],
        tiepoint: [0, 0, 0, geom.originX, geom.originY, 0],
        // The heights' datum and unit (settings.verticalDatum: the georeference's).
        geoKeys: geoKeysForEpsg(tags.code, tags.geographic, {
          datum: settings.verticalDatum,
          unit: tags.geographic ? 'm' : frame.unit,
        }),
      },
      { blockSize: DEM_BLOCK, compress: deflateTile, previewMaxDim: DEM_PLANE_MAX },
    )
    // The support plane at the overview the builder keeps (its first level that fits
    // DEM_PLANE_MAX, sized as the COG halves it): the share of measured cells in each.
    const ovLevels = planCogFromTiles({ width: geom.width, height: geom.height, tileSize: DEM_TILE }).levels
    const ovIndex = ovLevels.findIndex((l) => Math.max(l.width, l.height) <= DEM_PLANE_MAX)
    const supportOv = createSupportOverview(ovLevels[ovIndex].width, ovLevels[ovIndex].height, 2 ** ovIndex)
    const totals = { count: 0, filled: 0, zMin: Infinity, zMax: -Infinity, blocks: 0 }
    // Blocks are added one at a time, in the order they arrive (the COG takes any order).
    let queue = Promise.resolve()
    const add = (b) => {
      const run = queue.then(async () => {
        supportOv.add(b)
        await builder.addBlock(b)
        totals.count += b.count
        totals.filled += b.filled
        if (b.zMin < totals.zMin) totals.zMin = b.zMin
        if (b.zMax > totals.zMax) totals.zMax = b.zMax
        totals.blocks++
      })
      queue = run.catch(() => {})
      return run
    }
    return {
      geom: geomOnly(geom),
      frame,
      frameSpec,
      settings,
      label,
      unit,
      builder,
      supportOv,
      ovLevels,
      ovIndex,
      totals,
      add,
      drain: () => queue,
      workers: 1,
      t0: performance.now(),
    }
  }

  async function finishDemSession(session, emit) {
    const { geom, frame, frameSpec, settings, label, unit, builder, supportOv, ovLevels, ovIndex } = session
    await session.drain()
    const res = { ...session.totals }
    if (res.zMin > res.zMax) {
      res.zMin = 0
      res.zMax = 0
    }
    emit('progress', [1, 1, msg('progress.label.writingGeotiff'), 0.96])
    const { parts, preview, levels } = await builder.finish()
    const cog = new Blob(parts, { type: 'image/tiff' })

    // The overview plane: level k of the COG, k halvings of the grid, same origin.
    const k = levels.findIndex((l) => l.width === preview.width && l.height === preview.height)
    const ov = {
      width: preview.width,
      height: preview.height,
      gsd: geom.gsd * 2 ** k,
      originX: geom.originX,
      originY: geom.originY,
      data: preview.data,
    }
    let holesFilled = 0
    if (settings.fillHoles) {
      holesFilled = fillEnclosedGaps(ov.data, ov.width, ov.height)
      emit('log', [
        `${label}: enclosed gaps are filled in the ${ov.width}×${ov.height} overview only; ` +
          `the full-resolution grid keeps them open`,
        'warn',
        'Products',
      ])
    }
    const mask = new Uint8Array(ov.width * ov.height)
    let zMin = Infinity,
      zMax = -Infinity
    for (let i = 0; i < mask.length; i++) {
      const z = ov.data[i]
      if (Number.isNaN(z)) continue
      mask[i] = 1
      if (z < zMin) zMin = z
      if (z > zMax) zMax = z
    }
    if (zMin > zMax) {
      zMin = res.zMin
      zMax = res.zMax
    }
    const grid = { ...ov, mask, zMin, zMax }
    // The builder's overview must be the level the support was binned to.
    const support =
      ovLevels[ovIndex].width === ov.width && ovLevels[ovIndex].height === ov.height ? supportOv.finish() : null
    const previewBlob = settings.previews === false ? null : await demPreviewPng(grid, settings.style)
    emit('log', [
      `${label}: ${geom.width}×${geom.height} @ ${geom.gsd.toPrecision(3)} ${unit}/px in ` +
        `${pluralize(res.blocks, 'block')} of ${DEM_BLOCK}² on ${pluralize(session.workers, 'worker')}, ` +
        `z ${res.zMin.toPrecision(4)}–${res.zMax.toPrecision(4)}, ` +
        `${res.count} measured + ${res.filled} filled cells (${frame.crs}); GeoTIFF ${formatBytes(cog.size)} ` +
        `in ${((performance.now() - session.t0) / 1000).toFixed(1)} s, overview ${ov.width}×${ov.height} @ ` +
        `${ov.gsd.toPrecision(3)} ${unit}/px`,
      'info',
      'Products',
    ])
    emit('progress', [1, 1, msg('progress.label.done')])
    const result = {
      width: ov.width,
      height: ov.height,
      gsd: ov.gsd,
      originX: ov.originX,
      originY: ov.originY,
      data: ov.data,
      mask,
      ...(support && { support }),
      zMin: res.zMin,
      zMax: res.zMax,
      count: res.count,
      filled: res.filled + holesFilled,
      holesFilled,
      cog,
      fullWidth: geom.width,
      fullHeight: geom.height,
      fullGsd: geom.gsd,
      tileSize: DEM_TILE,
      frame: frameDescriptor(frame, frameSpec),
      crs: frame.crs,
      unit: frame.unit,
      previewBlob,
      ...(settings.style && { style: settings.style }),
    }
    return { result, transfer: [ov.data.buffer, mask.buffer, ...(support ? [support.buffer] : [])] }
  }

  // The planning worker's split DEM: its writer and totals (startDemSession).
  let demSession = null

  // A split DEM's blocks, on one of the other workers: it takes the next block from the
  // shared counter `next` (Int32Array, shared memory) until none is left, and sends each
  // as a 'block' event (its arrays transferred). `pos` and the plan's lists are the
  // planning worker's, in shared memory. → { blocks } (how many this worker built)
  async function demBlocks([pos, plan, geom, opts, next], { emit }) {
    const nBlocks = plan.nbx * plan.nby
    let blocks = 0
    for (let k = Atomics.add(next, 0, 1); k < nBlocks; k = Atomics.add(next, 0, 1)) {
      const b = rasterizeDemBlock(pos, plan, geom, k, opts)
      emit('block', [b], [b.data.buffer, b.measured.buffer])
      blocks++
    }
    return { result: { blocks } }
  }

  // A block of a split DEM, into the planning worker's GeoTIFF.
  async function demCogAdd([b]) {
    if (!demSession) throw new Error('demCogAdd: no DEM in progress on this worker')
    await demSession.add(b)
    return { result: true }
  }

  // The end of a split DEM, on the planning worker: the GeoTIFF finished and the record
  // generateDem returns.
  async function demFinish(_args, { emit }) {
    const session = demSession
    demSession = null
    if (!session) throw new Error('demFinish: no DEM in progress on this worker')
    return finishDemSession(session, emit)
  }

  return {
    generateDem,
    demPreview,
    demBlocks,
    demCogAdd,
    demFinish,
  }
}
