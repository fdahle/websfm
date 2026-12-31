// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../../core/i18n/msg.js'
import { markRaw, shallowRef, watch } from 'vue'
import * as opfs from '../../utils/opfs.js'
import {
  buildLod as workerBuildLod,
  extractLod as workerExtractLod,
  exportLod as workerExportLod,
  transformLod as workerTransformLod,
  planLodEdit as workerPlanLodEdit,
  editLodTile as workerEditLodTile,
  releaseLodSource as workerReleaseLodSource,
  buildLodChunk as workerBuildLodChunk,
  finishLodPool as workerFinishLodPool,
  POOL_SIZE,
  exportPointTiles as workerExportPointTiles,
  importCopc as workerImportCopc,
  isAbort,
  runSignal,
} from '../../workers/computeClient.js'
import { readCopcNode } from '../../workers/copcNodeClient.js'
import { openCloudSource, isCopcLod, lodFileNames } from '../../core/lod/cloudSource.js'
import { LOD_MIN_POINTS, CHUNK_MAX } from '../../core/lod/build.js'
import { postableCopy } from '../../core/bigArray.js'
import { outlierLimit } from '../../core/products/cloudEdit.js'
import { clothNote, classCountsLine } from '../../core/lod/clothNote.js'
import { DEFAULT_BUDGET_BYTES } from '../../core/dense/memBudget.js'
import { pluralize } from '../../core/textFormat.js'
import { stampOf } from '../../core/products/productSet.js'
import { progressShare } from '../../core/runSteps.js'
import { holdLock } from '../../utils/heldLock.js'
import { showToast } from '../../composables/useToasts.js'

// A neighbourhood edit of a streamed cloud (Filter, Classify ground) runs tile by tile;
// with more than one tile the tiles go to the whole pool. Each worker holds one tile at
// a time and gets its share of the memory budget, so the tiles are smaller the more
// workers there are: a tile's edit peaks at about this many bytes per point (read, the
// outlier filter's tree and neighbour means, the output; ~100 B measured, plus the read).
const TILE_BYTES_PER_POINT = 160
const MIN_TILE_POINTS = 1_000_000
const MAX_TILE_POINTS = 6_000_000
// An octree build sorts the points into chunks (one worker: one pass over the source),
// then builds each chunk's subtree on any worker, one chunk at a time each, so a chunk
// holds at most its worker's share of the memory budget: about this many bytes per point
// (the chunk's columns, its subtree's index lists, the encoded nodes).
const CHUNK_BYTES_PER_POINT = 150

// Level-of-detail octrees of dense clouds (dev/planning/plan-lod.md). The octree is
// built in the compute worker straight into the project's lod/ folder; the cloud keeps
// its metadata as `cloud.lod` (persisted with the cloud), the viewer reads its nodes
// on demand. An octree belongs to the cloud object it was built from: every edit makes
// a new cloud, which has none until it is built again.
//
// A COPC file (core/lod/copc.js) needs no octree of ours: it is copied into lod/ as it
// is and read in place (`lod.format === 'copc'`, the file is `lod.dataFile`).
// An octree built over the pool (buildOnPool): the bar's share of reading the source,
// then of building the chunks; joining them takes the rest. A guess: the read decodes
// or transforms every point, a chunk only sorts its own, the join copies.
const OCTREE_SHARES = [0.5, 0.4]

// The cloud whose octree a run is waiting for ({ cloudId, name, points }), or null: what
// the UI says while the run stands still.
export const lodWait = shallowRef(null)

// `promise`, or the running run's Cancel (an AbortError) if that comes first: for a run
// that waits for work which is not its own, and so goes on after the Cancel.
function untilCancelled(promise, signal = runSignal()) {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason)
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}

export function createCloudLod({
  clouds,
  log,
  save,
  projectId,
  makeCloudId,
  selectedCloudId,
  projectCrs = () => null,
  heldLodFiles = () => [],
}) {
  // Octree names being written, kept by pruning; each holds the Web Lock of its name
  // (opfs.lodBuildLock) while it does, so another tab's prune leaves its temporary files alone.
  const building = new Map() // name → release
  const startBuilding = (name) => building.set(name, holdLock(opfs.lodBuildLock(name)))
  const endBuilding = (name) => {
    building.get(name)?.()
    building.delete(name)
  }

  async function prune() {
    const pid = projectId()
    if (!pid) return 0
    const keep = new Set()
    for (const c of clouds.value) if (c.lod) for (const f of lodFileNames(c.lod)) keep.add(f)
    // Octrees an undo step can bring back (cloudEdits.js).
    for (const f of heldLodFiles()) keep.add(f)
    for (const name of building.keys()) {
      keep.add(`${name}.lod`)
      keep.add(`${name}.hier`)
      keep.add(`${name}.copc.laz`)
    }
    return opfs.pruneLodFiles(pid, keep, { building: building.size > 0 })
  }

  // The octree's files: { data, hierarchy (null for a COPC file) }.
  async function lodFiles(pid, lod) {
    const [data, hierarchy] = await Promise.all([
      opfs.loadLodFile(pid, lod.dataFile),
      lod.hierarchyFile ? opfs.loadLodFile(pid, lod.hierarchyFile) : null,
    ])
    return { data, hierarchy }
  }

  // An octree written for a project that is no longer the open one (closed or switched
  // while the worker ran): no cloud of that project names it, so its files go now
  // rather than at that project's next open.
  async function discard(dir, meta) {
    for (const f of lodFileNames(meta)) await dir.removeEntry(f).catch(() => {})
  }

  // An octree build over the pool. `first(pool)` runs the op that reads the source
  // (buildLod or transformLod, with `pool` when the pool has more than one worker); when
  // it comes back with chunks, every worker builds the next one until none is left, and
  // one worker joins them into the data file. `report`: the log line's kind, as the op
  // writes it (workers/ops/lod.js reportOctree). `background`: a Cancel of whatever run
  // goes on beside it leaves it alone (computeClient.js). → the octree's metadata
  //
  // The three parts each count from 0 and the bar never goes back, so each fills its
  // share of `onProgress`: the read, the chunks, the join (OCTREE_SHARES, a guess from
  // the read being the longest). `first(pool, report)` reports through `report`.
  async function buildOnPool(first, { dir, name, report, background }, onProgress) {
    if (POOL_SIZE < 2) return first(null, onProgress)
    const startedAt = Date.now()
    const tmpDir = `build-${name}`
    const chunkMax = Math.max(
      1_000_000,
      Math.min(CHUNK_MAX, Math.floor(DEFAULT_BUDGET_BYTES / POOL_SIZE / CHUNK_BYTES_PER_POINT)),
    )
    const [readShare, chunkShare] = OCTREE_SHARES
    const r = await first({ tmpDir, chunkMax }, progressShare(onProgress, 0, readShare))
    if (!r?.pooled) return r
    const chunkBar = progressShare(onProgress, readShare, chunkShare)
    const joinBar = progressShare(onProgress, readShare + chunkShare, 1 - readShare - chunkShare)
    const { chunks, ...state } = r.pooled
    const n = chunks.length
    const workers = Math.min(POOL_SIZE, n)
    const total = chunks.reduce((a, c) => a + c.count, 0)
    const parts = new Array(n)
    let next = 0,
      built = 0,
      failed = false
    await Promise.all(
      Array.from({ length: workers }, async (_, w) => {
        try {
          while (!failed && next < n) {
            const index = next++
            const part = await workerBuildLodChunk(
              { tmpDir, state, chunk: chunks[index], index },
              { worker: w, background },
            )
            parts[index] = { index, ...part }
            built += chunks[index].count
            chunkBar(built, total, msg('progress.label.buildingOctree'), built / total)
          }
        } catch (err) {
          failed = true
          throw err
        }
      }),
    )
    return workerFinishLodPool(
      { tmpDir, state, parts, dir, name, extra: r.extra, report: { ...report, startedAt, workers } },
      {
        onLog: (m, l, c) => log(m, l, c ?? 'Products'),
        onProgress: (d, t, lbl, f) => joinBar(d, t, lbl, f),
        background,
      },
    )
  }

  // → the cloud's new `lod` metadata, or null (refused, failed). A second call while the
  // cloud's build runs (an export waiting for the background build) shares that build.
  // It belongs to the cloud, not to the run that asked for it or waits for it, so it is
  // background work: a Cancel ends the wait (untilCancelled), not the build. Only a build
  // that shares a worker with a job of the cancelled run goes down with that worker; the
  // cloud still needs its octree, so that one starts over.
  const inflight = new WeakMap()
  function buildCloudLod(cloudId, onProgress) {
    const cloud = clouds.value.find((c) => c.id === cloudId)
    if (!cloud) return Promise.resolve(null)
    if (inflight.has(cloud)) return inflight.get(cloud)
    const run = (async () => {
      for (;;) {
        const built = await buildCloudLodNow(cloudId, onProgress)
        if (built !== CANCELLED) return built
      }
    })().finally(() => inflight.delete(cloud))
    inflight.set(cloud, run)
    return run
  }
  const CANCELLED = Symbol('build ended with its worker')
  async function buildCloudLodNow(cloudId, onProgress) {
    const cloud = clouds.value.find((c) => c.id === cloudId)
    const pid = projectId()
    if (!cloud || cloud.kind !== 'dense' || !cloud.count || !pid) return null
    const name = `${cloud.id}-${Date.now().toString(36)}`
    // Copies the worker may keep; a shared cloud (core/bigArray.js, past 2 GiB) is sent as
    // a view of itself, which a copy could not be.
    const pos = postableCopy(cloud.pos, 3 * cloud.count),
      col = cloud.col ? postableCopy(cloud.col, 3 * cloud.count) : null
    const attributes = {}
    for (const [k, a] of Object.entries(cloud.attributes ?? {})) attributes[k] = postableCopy(a, cloud.count)
    const transfer = [pos.buffer, ...(col ? [col.buffer] : []), ...Object.values(attributes).map((a) => a.buffer)]
    startBuilding(name)
    try {
      const dir = await opfs.lodDir(pid)
      const meta = await buildOnPool(
        (pool, report) =>
          workerBuildLod(
            { cloud: { count: cloud.count, pos, col, attributes }, dir, name, pool },
            {
              onLog: (m, l, c) => log(m, l, c ?? 'Products'),
              onProgress: (d, t, lbl, f) => report?.(d, t, lbl, f),
              transfer,
              background: true,
            },
          ),
        { dir, name, report: { kind: 'build' }, background: true },
        onProgress,
      )
      // The cloud may have been replaced or removed meanwhile, or its project closed:
      // then the files go.
      const live = projectId() === pid ? clouds.value.find((c) => c.id === cloudId) : null
      if (live !== cloud) {
        await discard(dir, meta)
        return null
      }
      // Stamped with the generation it was built from: a reopen keeps it only for the
      // same points (cloudSerde.js), as an edit renews `createdAt`.
      cloud.lod = markRaw({ ...meta, cloudCreatedAt: cloud.createdAt ?? null })
      await save()
      return meta
    } catch (err) {
      if (isAbort(err) && projectId() === pid && clouds.value.includes(cloud)) return CANCELLED
      log(`Level of detail failed: ${err?.message ?? err}`, 'error', 'Products')
      return null
    } finally {
      endBuilding(name)
      await prune().catch(() => {})
    }
  }

  // A LAS/LAZ too large to hold in memory, imported straight into an octree (a
  // *streamed* cloud, core/lod/streamed.js): the file is read in batches in the worker
  // and never held whole, here or there. → the new cloud, or null.
  async function importStreamedCloud(file, onProgress) {
    const pid = projectId()
    if (!pid) {
      log(
        `Cloud import: ${file.name} is too large to hold in memory, and streaming it needs a saved project`,
        'error',
        'Import',
      )
      return null
    }
    const id = makeCloudId()
    const name = `${id}-${Date.now().toString(36)}`
    startBuilding(name)
    try {
      const dir = await opfs.lodDir(pid)
      log(
        `Cloud import: ${file.name} is too large to hold in memory — streaming it into a level-of-detail octree`,
        'info',
        'Import',
      )
      const meta = await buildOnPool(
        (pool, report) =>
          workerBuildLod(
            { file, dir, name, pool },
            {
              onLog: (m, l, c) => log(m, l, c ?? 'Products'),
              onProgress: (d, t, lbl, f) => report?.(d, t, lbl, f),
            },
          ),
        { dir, name, report: { kind: 'import' } },
        onProgress,
      )
      if (projectId() !== pid) {
        await discard(dir, meta)
        log(`Cloud import: ${file.name} was not added — its project was closed while it streamed`, 'warn', 'Import')
        return null
      }
      const cloud = {
        id,
        name: `Imported (${file.name})`,
        kind: 'dense',
        createdAt: Date.now(),
        imported: true,
        cameras: markRaw(new Map()),
        count: meta.points,
        pos: null,
        col: null,
        lod: markRaw(meta),
        // A survey without colour reads best by height (a single colour shows no relief).
        ...(meta.layout.colour ? {} : { style: { field: 'elevation' } }),
      }
      clouds.value.push(cloud)
      selectedCloudId.value = cloud.id
      log(
        `Cloud import: added "${cloud.name}" — ${meta.points.toLocaleString('en')} points, streamed` +
          `${meta.layout.colour ? ', colour' : ''}`,
        'success',
        'Import',
      )
      await save()
      return cloud
    } catch (err) {
      return importFailed(file, err)
    } finally {
      endBuilding(name)
      await prune().catch(() => {})
    }
  }

  // Cancel ended it, or it failed, which the user is told.
  function importFailed(file, err) {
    if (isAbort(err)) {
      log(`Cloud import of ${file.name} cancelled`, 'info', 'Import')
      return null
    }
    const detail = String(err?.message ?? err)
    log(`Cloud import of ${file.name} failed: ${detail}`, 'error', 'Import')
    showToast(msg('toast.readFailed', { what: msg('toast.read.cloud') }), {
      detail: `${file.name}: ${detail}`,
      kind: 'error',
      ms: 6000,
    })
    return null
  }

  // A COPC file (core/lod/copc.js) imported as it is: it already is a level-of-detail
  // octree, so it is copied into the project's lod/ folder and read in place, never
  // decoded whole and never rebuilt. A streamed cloud like the others: drawn, cropped,
  // gridded, edited and exported through its octree. → the new cloud, or null.
  async function importCopcCloud(file, onProgress) {
    const pid = projectId()
    if (!pid) {
      log(`Cloud import: reading ${file.name} in place (COPC) needs a saved project`, 'error', 'Import')
      return null
    }
    const id = makeCloudId()
    const name = `${id}-${Date.now().toString(36)}`
    startBuilding(name)
    try {
      const dir = await opfs.lodDir(pid)
      log(`Cloud import: ${file.name} is a COPC file — reading its octree in place`, 'info', 'Import')
      const meta = await workerImportCopc(
        { file, dir, name },
        { onLog: (m, l, c) => log(m, l, c ?? 'Products'), onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, f) },
      )
      if (projectId() !== pid) {
        await discard(dir, meta)
        log(`Cloud import: ${file.name} was not added — its project was closed while it was copied`, 'warn', 'Import')
        return null
      }
      // Coordinates land as they are (no reprojection, as for every cloud import): say so
      // when the file's CRS is not the project's. A project still in its default
      // (geographic) CRS has not chosen one yet: a hint, not a warning.
      const crs = meta.file?.crs,
        project = projectCrs()
      if (crs && project && project !== 'local' && crs !== project) {
        const unset = project === 'EPSG:4326'
        log(
          `Cloud import: ${file.name} is in ${crs}, the project in ${project} — its coordinates are used as they are, not reprojected` +
            (unset ? `; set the project CRS to ${crs} to georeference the model into them` : ''),
          unset ? 'info' : 'warn',
          'Import',
        )
      }
      const cloud = {
        id,
        name: `Imported (${file.name})`,
        kind: 'dense',
        createdAt: Date.now(),
        imported: true,
        cameras: markRaw(new Map()),
        count: meta.points,
        pos: null,
        col: null,
        lod: markRaw(meta),
        ...(meta.layout.colour ? {} : { style: { field: 'elevation' } }),
      }
      clouds.value.push(cloud)
      selectedCloudId.value = cloud.id
      log(
        `Cloud import: added "${cloud.name}" — ${meta.points.toLocaleString('en')} points, read in place (COPC)` +
          `${meta.layout.colour ? ', colour' : ''}`,
        'success',
        'Import',
      )
      await save()
      return cloud
    } catch (err) {
      return importFailed(file, err)
    } finally {
      endBuilding(name)
      await prune().catch(() => {})
    }
  }

  // A source over the cloud's octree (core/lod/cloudSource.js: ours or a COPC file), or
  // null when it has none or its files are gone.
  async function openCloudLod(cloud) {
    const pid = projectId()
    if (!cloud?.lod || !pid) return null
    try {
      const lod = cloud.lod
      const { data, hierarchy } = await lodFiles(pid, lod)
      // A COPC node is a LASzip chunk: decoded in its own worker; the hierarchy pages
      // below the root are read as the view reaches them.
      return await openCloudSource(
        lod,
        { data, hierarchy },
        isCopcLod(lod) ? { readNode: (node, as) => readCopcNode(data, node, lod, as), hierarchy: 'lazy' } : {},
      )
    } catch (err) {
      // A cloud whose points are in memory does not need its octree: drop the
      // unreadable one (a new object, so the viewer draws it whole and the
      // background build makes a fresh octree). A streamed cloud has nothing else.
      const idx = projectId() === pid ? clouds.value.findIndex((c) => c === cloud || c.id === cloud.id) : -1
      if (idx >= 0 && clouds.value[idx].pos && clouds.value[idx].lod === cloud.lod) {
        const { lod: _lod, ...rest } = clouds.value[idx]
        clouds.value.splice(idx, 1, rest)
        log(
          `Level of detail: the octree of "${cloud.name}" could not be read (${err?.message ?? err}); drawing it whole and building it again`,
          'warn',
          'Products',
        )
      }
      return null
    }
  }

  // Every dense cloud of LOD_MIN_POINTS or more gets its octree in the background, one
  // at a time, once per cloud object (a failed build is not retried until it changes).
  const attempted = new WeakSet()
  let running = false
  async function buildMissing() {
    if (running || !projectId()) return
    running = true
    try {
      for (;;) {
        const next = clouds.value.find(
          (c) => c.kind === 'dense' && !c.lod && c.count >= LOD_MIN_POINTS && c.pos && !attempted.has(c),
        )
        if (!next) break
        attempted.add(next)
        log(
          `Level of detail: building the octree of "${next.name}" (${next.count.toLocaleString('en')} points)…`,
          'info',
          'Products',
        )
        await buildCloudLod(next.id)
      }
    } finally {
      running = false
    }
  }
  watch(
    () => clouds.value.map((c) => (c.lod ? null : c.count)),
    () => {
      buildMissing()
    },
  )

  // The octree a step reads: the cloud's, else the one of the build running in the
  // background (or one started now), waited for. Null when none can be built. A Cancel
  // during the wait throws, and the build goes on.
  async function octreeFor(cloud, onProgress) {
    if (cloud?.lod || !cloud?.id || !projectId()) return cloud?.lod ?? null
    lodWait.value = { cloudId: cloud.id, name: cloud.name, points: cloud.count }
    log(`Level of detail: waiting for the octree of "${cloud.name}"`, 'info', 'Products')
    onProgress?.(0, 1, msg('progress.label.buildingOctree'), 0)
    try {
      await untilCancelled(buildCloudLod(cloud.id))
    } finally {
      lodWait.value = null
    }
    return cloud.lod ?? null
  }

  // Points of a cloud's octree into memory (core/lod/extract.js), for a tool that
  // needs resident points: a box, a point budget (met by stopping at a level, so the
  // cloud is thinned evenly), a spacing that is fine enough, LAS classes.
  // → { cloud: { count, pos, col?, attributes }, plan: { level, deepest, spacing, complete } }
  async function extractCloudPoints(cloud, opts = {}, onProgress) {
    const pid = projectId()
    const octree = await octreeFor(cloud, onProgress)
    if (!octree || !pid) throw new Error('the cloud has no octree')
    const { data, hierarchy } = await lodFiles(pid, octree)
    return workerExtractLod(
      { lod: JSON.parse(JSON.stringify(octree)), data, hierarchy, ...opts },
      { onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, f) },
    )
  }

  // A cloud written from its octree (a streamed cloud's export): → { blob, count }
  // `sim` (a georeference) with `crsCode` places a LAS, LAZ or E57 in the project's CRS
  // (`crsWkt` names it in an E57); `filter` ({ excludeClasses, region }) keeps only the
  // points the Points filters keep.
  async function exportCloudLod(
    cloud,
    {
      format,
      color = true,
      sim = null,
      crsCode = null,
      geographic = false,
      vertical = null,
      filter = null,
      name,
      crsWkt = null,
    } = {},
    onProgress,
  ) {
    const pid = projectId()
    if (!cloud?.lod || !pid) throw new Error('the cloud has no octree')
    const { data, hierarchy } = await lodFiles(pid, cloud.lod)
    return workerExportLod(
      {
        lod: JSON.parse(JSON.stringify(cloud.lod)),
        data,
        hierarchy,
        format,
        color,
        sim: sim ? JSON.parse(JSON.stringify(sim)) : null,
        crsCode,
        geographic,
        vertical,
        filter: filter ? JSON.parse(JSON.stringify(filter)) : null,
        name: name ?? cloud.name,
        crsWkt,
      },
      { onLog: (m, l, c) => log(m, l, c ?? 'Products'), onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, f) },
    )
  }

  // A cloud's octree as a 3D Tiles tileset (core/lod/tiles3d.js), one tile per node:
  // placement { sim, origin, transform } from the caller. → { blob, tiles, contentTiles, points, levels }
  async function exportCloudTiles(
    cloud,
    { sim = null, origin, transform = null, curvatureR = 0, color = true, prefix = '' } = {},
    onProgress,
  ) {
    const pid = projectId()
    if (!cloud?.lod || !pid) throw new Error('the cloud has no octree')
    const { data, hierarchy } = await lodFiles(pid, cloud.lod)
    return workerExportPointTiles(
      {
        lod: JSON.parse(JSON.stringify(cloud.lod)),
        data,
        hierarchy,
        sim,
        origin,
        transform,
        curvatureR,
        color,
        prefix,
      },
      { onLog: (m, l, c) => log(m, l, c ?? 'Products'), onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, f) },
    )
  }

  // A neighbourhood edit's tiles on the pool (core/lod/transform.js planTiledEdit): each
  // worker takes the next tile until none is left, and writes its output to a temporary
  // file; the outlier filter's limit comes from every tile's statistics; one worker
  // builds the octree from the files. → the octree's metadata, or undefined where one
  // worker does it all (one tile, one worker, an outlier filter that is not last, or
  // `settings.split === false`).
  async function editTilesOnPool(input, onProgress) {
    const { mode, settings } = input
    const methods = settings.methods ?? []
    if (POOL_SIZE < 2 || settings.split === false || (mode !== 'filter' && mode !== 'classify-ground')) return undefined
    if (mode === 'filter' && methods.includes('sor') && methods.at(-1) !== 'sor') return undefined
    const t0 = performance.now()
    const budget = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
    const tilePoints = Math.max(
      MIN_TILE_POINTS,
      Math.min(settings.tilePoints ?? MAX_TILE_POINTS, Math.floor(budget / POOL_SIZE / TILE_BYTES_PER_POINT)),
    )
    const files = { lod: input.lod, data: input.data, hierarchy: input.hierarchy }
    const plan = await workerPlanLodEdit({ ...files, mode, settings, tilePoints }, { worker: 0 })
    const n = plan.tiles.length
    const workers = Math.min(POOL_SIZE, n)
    if (workers < 2) {
      await workerReleaseLodSource(0)
      return undefined
    }
    log(
      `${plan.label}: ${pluralize(n, 'tile')} of up to ${(tilePoints / 1e6).toFixed(1)} M points with a ` +
        `${plan.halo.toPrecision(3)}-unit margin, on ${pluralize(workers, 'worker')}`,
      'info',
      'Products',
    )
    const dir = `edit-${input.name}`
    const results = new Array(n)
    let next = 0,
      done = 0,
      failed = false
    try {
      await Promise.all(
        Array.from({ length: workers }, async (_, w) => {
          try {
            while (!failed && next < n) {
              const tile = next++
              results[tile] = await workerEditLodTile({ ...files, plan, tile, dir }, { worker: w })
              done++
              onProgress?.(
                done,
                n + 1,
                mode === 'filter' ? msg('progress.label.filteringTiles') : msg('progress.label.classifyingTiles'),
                done / (n + 1),
              )
            }
          } catch (err) {
            failed = true
            throw err
          }
        }),
      )
    } finally {
      await Promise.all(Array.from({ length: workers }, (_, w) => workerReleaseLodSource(w).catch(() => {})))
    }
    let limit = null
    if (plan.sor) {
      const s = outlierLimit(results.map((r) => r.stats).filter(Boolean), plan.sor.stdRatio)
      limit = s.limit
      log(
        `Filter (outlier): mean neighbour distance ${s.mu.toFixed(4)} ±${s.sigma.toFixed(4)} over the whole cloud, limit ${limit.toFixed(4)}`,
        'info',
        'Products',
      )
    }
    if (mode === 'classify-ground') {
      log(classCountsLine(results.map((r) => r.counts)), 'info', 'Products')
      const note = clothNote(
        results.map((r) => r.cloth),
        settings.clothResolution ?? 1,
        settings.metresPerUnit ?? 1,
      )
      if (note) log(note, 'warn', 'Products')
    }
    log(
      `${plan.label}: ${pluralize(n, 'tile')} on ${pluralize(workers, 'worker')} in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'info',
      'Products',
    )
    // The tiles filled n / (n + 1) of the bar; the octree of their outputs fills the rest.
    return buildOnPool(
      (pool, report) =>
        workerTransformLod(
          { ...input, tiles: { dir, plan, limit }, pool },
          {
            onLog: (m, l, c) => log(m, l, c ?? 'Products'),
            onProgress: (d, t) => report?.(d, t, msg('progress.label.sortingOctree'), d / Math.max(1, t)),
          },
        ),
      { dir: input.dir, name: input.name, report: { kind: 'edit', sourcePoints: input.lod.points } },
      progressShare(onProgress, n / (n + 1), 1 / (n + 1)),
    )
  }

  // An edit of a streamed cloud (core/lod/transform.js): its points go through the
  // edit into a new octree, and so a NEW streamed cloud, as every edit is non-destructive.
  // mode 'crop' (invert) | 'mask' | 'classify' | 'filter' | 'classify-ground'. → the cloud, or null
  async function editStreamedCloud(source, { mode, settings = {}, name }, onProgress) {
    const pid = projectId()
    if (!source?.lod || !pid) return null
    const id = makeCloudId()
    const fileName = `${id}-${Date.now().toString(36)}`
    startBuilding(fileName)
    try {
      const { data, hierarchy } = await lodFiles(pid, source.lod)
      const dir = await opfs.lodDir(pid)
      const input = {
        lod: JSON.parse(JSON.stringify(source.lod)),
        data,
        hierarchy,
        dir,
        name: fileName,
        mode,
        settings: JSON.parse(JSON.stringify(settings)),
      }
      const meta =
        (await editTilesOnPool(input, onProgress)) ??
        (await buildOnPool(
          (pool, report) =>
            workerTransformLod(
              { ...input, pool },
              {
                onLog: (m, l, c) => log(m, l, c ?? 'Products'),
                onProgress: (d, t, lbl, f) => report?.(d, t, lbl, f),
              },
            ),
          { dir, name: fileName, report: { kind: 'edit', sourcePoints: source.lod.points } },
          onProgress,
        ))
      if (projectId() !== pid) {
        await discard(dir, meta)
        log(`Cloud edit: "${name}" was not added — its project was closed while the edit ran`, 'warn', 'Products')
        return null
      }
      const cloud = {
        id,
        name,
        kind: 'dense',
        createdAt: Date.now(),
        derived: true,
        basedOn: [stampOf(source)],
        ...(source.imported ? { imported: true } : {}),
        cameras: markRaw(new Map()),
        count: meta.points,
        pos: null,
        col: null,
        lod: markRaw(meta),
        ...(source.style ? { style: JSON.parse(JSON.stringify(source.style)) } : {}),
      }
      clouds.value.push(cloud)
      selectedCloudId.value = cloud.id
      await save()
      return cloud
    } finally {
      endBuilding(fileName)
      await prune().catch(() => {})
    }
  }

  return {
    buildCloudLod: (cloudId, onProgress) => untilCancelled(buildCloudLod(cloudId, onProgress)),
    openCloudLod,
    importStreamedCloud,
    importCopcCloud,
    extractCloudPoints,
    exportCloudLod,
    exportCloudTiles,
    editStreamedCloud,
    pruneLod: prune,
  }
}
