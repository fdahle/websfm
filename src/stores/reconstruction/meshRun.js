// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Build Mesh (reconstruction/dense.js): Poisson meshing of a cloud on the worker pool,
// with the depth maps as optional extra input.
//
// Moved verbatim from the store: everything it shares comes in by name.

import { toRaw } from 'vue'
import { meshSteps, progressShare } from '../../core/runSteps.js'
import { meshDepthBasis, tileTask } from '../../core/products/mesh.js'
import { regionContains } from '../../core/products/region.js'
import {
  POOL_SIZE,
  isAbort,
  releaseIdleWorkers,
  recycleWorker,
  meshify as workerMeshify,
  meshPrepare as workerMeshPrepare,
  meshTile as workerMeshTile,
  meshFinish as workerMeshFinish,
} from '../../workers/computeClient.js'
import { DEFAULT_BUDGET_BYTES, formatBytes } from '../../core/dense/memBudget.js'
import { pluralize } from '../../core/textFormat.js'
import { msg } from '../../core/i18n/msg.js'
import { render } from '../../core/i18n/index.js'
import { MESH_NEEDS_LOWER_QUALITY, lowerMeshQuality, lowerQualityNeed } from '../../core/products/meshQuality.js'
import { TEXTURE_DEFAULTS } from '../../core/defaults.user.js'
import { applyTuningOverrides } from '../tuningOverrides.js'
import { isSharedArray, postableCopy } from '../../core/bigArray.js'
import { poissonHeapBytes } from '../../core/products/mesh.js'
import { useExternalStore } from '../useExternalStore.js'

// The bar's share of the surface when the run textures the mesh too; the texture takes
// the rest. The two take about as long (an object of 6,000 triangles: 2.2 s and 2.0 s).
const MESH_TEXTURE_SPLIT = 0.5

export function createMeshRun({
  activeRegion,
  cancelled,
  clipToRegion,
  clouds,
  denseSummary,
  log,
  mainSparseCloud = null,
  meshSource,
  meshSources,
  reconStatus,
  save,
  textureForMesh = null,
  upsertMeshCloud,
}) {
  // Build Mesh ▸ Auto depth's inputs for the dialog (core/products/mesh.js meshDepthBasis):
  // a strided sample of the source, clipped by the Region as generateMesh clips it, with
  // the fusion merge cell as spacing (0 for an imported cloud, whose spacing the run
  // estimates). Kept per cloud, region and spacing; null without a resident source.
  const DEPTH_SAMPLE = 200_000
  let depthBasisMemo = { key: null, value: null }
  function meshDepthInputs(sourceId) {
    const pick = sourceId != null ? meshSources.value.find((s) => s.id === sourceId) : meshSource.value
    const dense = pick ? clouds.value.find((c) => c.id === pick.id) : null
    if (!dense?.pos || !(dense.count > 0)) return null
    const region = dense.imported ? null : activeRegion()
    const spacing = dense.imported ? 0 : (denseSummary.value?.mergeCell ?? 0)
    const key = JSON.stringify([dense.id, dense.count, region, spacing])
    if (depthBasisMemo.key === key) return depthBasisMemo.value
    const pos = toRaw(dense.pos)
    const stride = Math.max(1, Math.ceil(dense.count / DEPTH_SAMPLE))
    const sample = new Float64Array(Math.ceil(dense.count / stride) * 3)
    let m = 0
    let seen = 0
    for (let i = 0; i < dense.count; i += stride) {
      seen++
      const x = pos[i * 3],
        y = pos[i * 3 + 1],
        z = pos[i * 3 + 2]
      if (region && !regionContains(region, x, y, z)) continue
      sample[m * 3] = x
      sample[m * 3 + 1] = y
      sample[m * 3 + 2] = z
      m++
    }
    const value = meshDepthBasis(sample.subarray(0, m * 3), { count: (dense.count * m) / seen, spacing })
    depthBasisMemo = { key, value }
    return value
  }

  // Mesh — screened Poisson over a dense cloud with oriented normals: `settings.sourceId`
  // when given (the modal's picker), else `meshSource` — never "the first dense cloud".
  // Sends disposable copies of the dense buffers to the worker. Keeping the
  // authoritative arrays here costs one temporary copy, but makes cancellation
  // genuinely non-destructive: terminating a worker cannot strand detached
  // source buffers. Upserts a single kind:'mesh' cloud.
  // → { error: { code, depth, suggestedQuality, suggestedSettings } } when the mesh needs
  // a lower quality (core/products/meshQuality.js), for the caller to offer it; else
  // nothing.
  async function generateMesh(settings = {}, onProgress) {
    const tRun = performance.now()
    // replaceMain: Mesh ▸ Replace the main mesh (where the mesh goes, not how it is built).
    // texture: Texture Mesh's run settings (Build Mesh ▸ Texture), or null for vertex
    // colours alone.
    const { sourceId, replaceMain, texture = null, ...meshSettings } = settings
    const pick = sourceId != null ? meshSources.value.find((s) => s.id === sourceId) : meshSource.value
    const dense = pick ? clouds.value.find((c) => c.id === pick.id) : null
    if (!dense?.count) {
      log(
        sourceId != null
          ? 'Mesh: the chosen dense cloud is gone or has no normals'
          : 'Mesh: build a dense cloud (with normals) first',
        'warn',
        'Products',
      )
      return
    }
    if (!dense.nrm || dense.nrm.length < dense.count * 3) {
      log(
        'Mesh: the dense cloud has no per-point normals — build it again (Reconstruct ▸ Dense Model) or estimate them (Tools ▸ Point Cloud ▾ ▸ Estimate normals…)',
        'warn',
        'Products',
      )
      return
    }
    // The fusion merge cell is the sample spacing of the clouds fused in this project's
    // frame — the computed cloud and its edits. An imported cloud (or an edit of one)
    // has its own spacing, which the worker estimates.
    const mergeCell = dense.imported ? 0 : (denseSummary.value?.mergeCell ?? 0)
    log(
      `Mesh: source "${dense.name ?? 'Dense'}" (${dense.count.toLocaleString('en')} points` +
        `${dense.derived ? ', edited' : ''}${dense.imported ? ', imported' : ''})`,
      'info',
      'Products',
    )
    const clipped = clipToRegion(dense, 'Mesh')
    if (clipped && !clipped.count) {
      log('Mesh: no point of the source lies inside the region', 'warn', 'Products')
      return
    }
    // A shared cloud (core/bigArray.js, past 178 M points) goes as a view of itself:
    // nothing can detach it, and a copy would be one buffer over 2 GiB.
    const posCopy = clipped ? clipped.pos : postableCopy(dense.pos)
    const colCopy = clipped ? (clipped.col ?? null) : dense.col ? postableCopy(dense.col) : null
    const nrmCopy = clipped ? clipped.nrm : postableCopy(dense.nrm)
    const input = {
      dense: { count: clipped ? clipped.count : dense.count, pos: posCopy, col: colCopy, nrm: nrmCopy },
      // Debug ▸ Flags / `set mesh.…` (stores/tuningOverrides.js).
      settings: applyTuningOverrides('mesh', { ...meshSettings, mergeCell }, (m) => log(m, 'warn', 'Products')),
    }
    const transfer = [posCopy.buffer]
    if (colCopy) transfer.push(colCopy.buffer)
    transfer.push(nrmCopy.buffer)
    // The bar: the surface, then the texture, each with its share (a bar never goes back,
    // so a texture counted from 0 again would sit behind a full bar); the steps it lists:
    // the surface's (one, or the tiles') and the texture.
    const photos = mainSparseCloud?.value?.cameras?.size ?? 0
    const textured = !!(texture && photos && textureForMesh)
    const tiled = POOL_SIZE > 1 && meshSettings.tiles !== 'off'
    const steps = meshSteps({ tiled, textured })
    const surfaceShare = textured ? MESH_TEXTURE_SPLIT : 1
    onProgress?.(0, 1, msg('progress.label.poisson'), 0, tiled ? 'prepare' : 'surface', steps)
    const surfaceProgress = progressShare(onProgress, 0, surfaceShare, 'surface')
    reconStatus.value = 'running'
    // Fresh workers: a solve that trapped (out of a wasm heap) leaves its worker's mesh
    // module unusable, and idle workers keep their last run's garbage in the pool.
    releaseIdleWorkers()
    try {
      const { mesh } = tiled
        ? await meshOnPool(input, transfer, meshSettings, surfaceProgress, {
            // Worker 0 keeps the input until the join; a shared cloud goes as a view.
            heldBytes:
              pageHeldBytes().pageBytes +
              [posCopy, colCopy, nrmCopy].reduce((n, a) => n + (a && !isSharedArray(a) ? a.byteLength : 0), 0),
          })
        : await workerMeshify(input, {
            onLog: (m, l, c) => log(m, l, c ?? 'Products'),
            onProgress: (d, t, lbl, f) => surfaceProgress(d, t, lbl, f),
            transfer,
          })
      if (!mesh || !mesh.nVerts) {
        log(
          'Mesh: Poisson made no surface — try a lower Octree depth, or check the cloud and its normals',
          'warn',
          'Products',
        )
        reconStatus.value = 'done'
        return
      }
      // Build Mesh ▸ Texture: the photo texture baked onto this mesh before it is kept, so
      // the run makes one textured mesh. Without one (no registered photo, or the bake
      // failed) the mesh keeps its vertex colours.
      if (texture && !photos)
        log('Mesh: no texture, as no photo is registered (no sparse model): vertex colours only', 'info', 'Products')
      const baked = textured
        ? await textureMeshRun(mesh, texture, progressShare(onProgress, surfaceShare, 1 - surfaceShare, 'texture'))
        : null
      const built = upsertMeshCloud(baked ? { ...baked.mesh, summary: mesh.summary } : mesh, {
        sourceId: dense.id,
        sourceName: dense.name ?? null,
        settings: meshSettings,
        replace: !!replaceMain,
        ...(baked
          ? { uv: baked.mesh.uv, texture: baked.texture, textureSummary: { ...baked.summary, settings: texture } }
          : {}),
      })
      reconStatus.value = 'done'
      log(
        `Mesh "${built.name}": ${mesh.count.toLocaleString('en')} triangles from "${dense.name}"` +
          (baked ? `, textured on ${pluralize(baked.texture.pages.length, 'page')}` : '') +
          ` in ${((performance.now() - tRun) / 1000).toFixed(1)} s`,
        'success',
        'Products',
      )
      await save()
    } catch (err) {
      if (cancelled(err, 'Mesh')) return
      const need = lowerQualityNeed(err)
      const lower = need && lowerMeshQuality(meshSettings, need.depth)
      const why = !lower
        ? (err?.message ?? err)
        : `the surface at octree depth ${need.depth} needs more memory than this browser gives the solver. ` +
          (lower.suggestedQuality
            ? `Build it at a lower quality (${render(msg(`mesh.preset.${lower.suggestedQuality}.label`))})`
            : 'Lower the octree depth, or set a Region around part of the scene')
      log(`Mesh failed: ${why}`, 'error', 'Products')
      reconStatus.value = 'error'
      if (lower) return { error: { code: MESH_NEEDS_LOWER_QUALITY, depth: need.depth, ...lower } }
    }
  }

  // What the open project holds in this tab: its clouds' point data and the reference
  // rasters' decoded planes (a Find GCPs reference can be gigabytes). All of it
  // (pageBytes), and the part in the tab's ArrayBuffer pool (pagePoolBytes; shared
  // arrays are wasm memory). Fusion and Build Mesh plan with what is left.
  function pageHeldBytes() {
    const rasterBytes = useExternalStore().heldBytes()
    let pageBytes = rasterBytes,
      pagePoolBytes = rasterBytes
    for (const c of clouds.value ?? [])
      for (const v of [c, c.attributes, c.points])
        for (const a of Object.values(v ?? {}))
          if (ArrayBuffer.isView(a)) {
            pageBytes += a.byteLength
            if (!isSharedArray(a)) pagePoolBytes += a.byteLength
          }
    return { pageBytes, pagePoolBytes }
  }

  // The texture step of Build Mesh: the mesh's photo texture, or null when it keeps its
  // vertex colours (logged: no registered photo, or the bake failed). A cancel goes on up.
  async function textureMeshRun(mesh, texture, onProgress) {
    // A workflow passes only the settings it changes; the worker fills in the rest the same way.
    const t = { ...TEXTURE_DEFAULTS, ...texture }
    log(
      `Mesh: texturing from the photos (up to ${pluralize(t.maxPages, 'page')} of ${t.pageSize} px, ` +
        `at most ${t.maxScale === 1 ? 'the native photo pixels' : `${t.maxScale} × the photo pixels`})`,
      'info',
      'Products',
    )
    const n = mesh.nVerts
    try {
      return await textureForMesh(
        {
          pos: mesh.pos.slice(0, n * 3),
          idx: mesh.idx.slice(),
          col: mesh.col ? mesh.col.slice(0, n * 3) : null,
        },
        texture,
        (d, t, lbl, f) => onProgress?.(d, t, lbl, f),
      )
    } catch (err) {
      if (isAbort(err)) throw err
      log(
        `Mesh: texturing failed: ${err?.message ?? err}. The mesh keeps its vertex colours; ` +
          'run Tools ▸ Mesh ▸ Texture to try again',
        'warn',
        'Products',
      )
      return null
    }
  }

  // Build Mesh with its tiles over the pool (workers/ops/mesh.js meshPrepare / meshTile /
  // meshFinish): worker 0 conditions the input and plans — and solves at once when one
  // solve fits — then the tiles go to as many workers as the memory budget holds solves of
  // the largest tile (each a wasm heap that keeps its high-water mark), and worker 0 joins
  // them. Resolves to { mesh }.
  async function meshOnPool(input, transfer, settings, onProgress, { heldBytes = 0 } = {}) {
    const onLog = (m, l, c) => log(m, l, c ?? 'Products')
    const runId = `mesh-${Date.now().toString(36)}`
    const prep = await workerMeshPrepare(
      { ...input, runId },
      { worker: 0, onLog, onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, f, 'prepare'), transfer },
    )
    if (prep.mesh) return prep
    const { share, tiles: n } = prep
    const tiles = share.tiling.tiles
    const perTile = poissonHeapBytes(Math.max(...tiles.map((t) => t.samples)), share.solveArgs.depth)
    const budget = settings.ramBudgetBytes > 0 ? settings.ramBudgetBytes : DEFAULT_BUDGET_BYTES
    // The tiles plan with the budget less what the tab already holds (the project's
    // clouds, worker 0's copy of the input): each solve's wasm heap keeps its high-water
    // mark until the worker goes. Worker 0 holds the run for the join, so the tiles go to
    // the others where the pool has them.
    const room = Math.max(perTile, budget - heldBytes)
    const first = POOL_SIZE > 1 ? 1 : 0
    const workers = Math.max(1, Math.min(POOL_SIZE - first, n, Math.floor(room / perTile)))
    log(
      `Mesh: ${n} tiles on ${pluralize(workers, 'worker')} (a solve ≤ ${formatBytes(perTile)} each, memory ` +
        `budget ${formatBytes(budget)}${heldBytes > 0 ? `, of which the open project and the input hold ${formatBytes(heldBytes)}` : ''})`,
      'info',
      'Products',
    )
    const JOIN = 0.05
    const done = new Float64Array(n)
    const report = (lbl) => {
      const f = done.reduce((a, b) => a + b, 0) / n
      onProgress?.(Math.round(f * n), n, lbl, (1 - JOIN) * f, 'tiles')
    }
    onProgress?.(0, n, msg('progress.label.meshingTiles', { n }), 0, 'tiles')
    // Largest tiles first, so the pool does not end on one long straggler.
    const queue = tiles.map((_, i) => i).sort((a, b) => tiles[b].samples - tiles[a].samples)
    const results = new Array(n)
    const runner = async (w) => {
      while (queue.length) {
        const i = queue.shift()
        // Only this tile's samples go, handed over (core/products/mesh.js tileTask).
        const task = tileTask(share, i)
        // One tile that fails fails the mesh: no other is started.
        results[i] = await workerMeshTile(
          { task },
          {
            worker: first + w,
            transfer: [task.input.pos.buffer, task.input.nrm.buffer, task.input.wgt.buffer],
            onLog,
            // The worker reports a tile's progress as its share of the whole bar.
            onProgress: (d, t, lbl, f) => {
              done[i] = Math.min(1, Math.max(0, (f ?? 0) * n - i))
              report(lbl)
            },
          },
        ).catch((err) => {
          queue.length = 0
          throw err
        })
        done[i] = 1
        report(msg('progress.label.tileDone', { i: i + 1, n }))
        // A fresh worker for the next tile: a wasm heap reused tile after tile grew
        // past the estimate (quarry at depth 11, 16 GB budget: the tab crept 13 → 19 GB
        // over 48 tiles; recycled, it peaks at 15.1 GB, for 2 % more time).
        if (queue.length) recycleWorker(first + w)
      }
    }
    await Promise.all(Array.from({ length: workers }, (_, w) => runner(w)))
    // The tile workers' heaps stay at their largest solve while they live: give them up
    // before worker 0 joins the tiles and colours the mesh (quarry at depth 11, 16 GB
    // budget: the join at 28–32 GB before, 6–9 GB after).
    releaseIdleWorkers({ keep: [0] })
    onProgress?.(n, n, msg('progress.label.joiningTiles'), 1 - JOIN, 'join')
    return workerMeshFinish({ runId, results }, { worker: 0, onLog })
  }

  return { generateMesh, meshDepthInputs, pageHeldBytes }
}
