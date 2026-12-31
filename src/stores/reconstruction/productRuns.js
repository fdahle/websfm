// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { computeSourceOf } from '../../utils/image.js'
import { DEFAULT_BUDGET_BYTES, formatBytes } from '../../core/dense/memBudget.js'
import { disabledUuids } from '../../core/imageEnabled.js'
import {
  stageDemPoints,
  coreExtent,
  DEM_STAGE_BYTES_PER_POINT,
  DEM_BIN_BYTES_PER_POINT,
} from '../../core/products/dem.js'
import { MAX_FLOAT64_XYZ_POINTS } from '../../core/bufferLimit.js'
import { lodWait } from './cloudLod.js'
import { demGridFor, orthoGridFor, orthoDemSurface } from '../../core/products/rasterSize.js'
import { gridGeometry } from '../../core/products/surface.js'
import { frameFromSpec } from '../../core/products/frameSpec.js'
import { photoGsd } from '../../core/products/photoGsd.js'
import { pointView } from '../../core/products/pointView.ts'
import { isStreamed } from '../../core/lod/streamed.js'
import { regionContains } from '../../core/products/region.js'
import {
  generateDem as workerGenerateDem,
  generateOrtho as workerGenerateOrtho,
  releaseIdleWorkers,
  orthoPlan as workerOrthoPlan,
  orthoShare as workerOrthoShare,
  orthoCogAdd as workerOrthoCogAdd,
  orthoFinish as workerOrthoFinish,
  demBlocks as workerDemBlocks,
  demCogAdd as workerDemCogAdd,
  demFinish as workerDemFinish,
  POOL_SIZE,
  isAbort,
  throwIfCancelled,
} from '../../workers/computeClient.js'
import { ORTHO_BLOCK } from '../../core/products/ortho.js'
import { createBlockProgress, createStepProgress, createLogPacer } from '../../utils/blockProgress.js'
import { pluralize } from '../../core/textFormat.js'
import { unitName } from '../../core/products/rasterUnits.js'
import { bufferFailureText } from '../../core/bufferLimit.js'
import { bigArrayCaps, transferList } from '../../core/bigArray.js'
import { stampOf } from '../../core/products/productSet.js'
import { demPointClasses, demClassesLabel } from '../../core/products/cloudStyle.js'
import { DEM_DEFAULTS, ORTHO_DEFAULTS } from '../../core/defaults.user.js'
import { msg } from '../../core/i18n/msg.js'
import { demSteps, orthoSteps, progressShare } from '../../core/runSteps.js'
import { render } from '../../core/i18n/index.js'
import { rollingShutterWarps } from '../../core/sfm/rollingShutter.js'
import { exposureOf } from '../../core/products/colourGains.js'
import { useExternalStore } from '../useExternalStore.js'

// Generating the computed rasters, split out of useReconstructionStore: the DEM
// from the densest cloud and the orthophoto over a DEM or mesh surface, each in
// the frame the settings ask for. The records themselves (rename, style, map
// layer, removal) are reconstruction/products.js.
//
// Deps are the store's own refs and helpers; the store keeps the state.

// The bar's share of reading a DEM's points from the cloud's octree; the grid takes the
// rest. A guess (the read can be most of a run on a large streamed cloud, or a moment on
// a small one): the progress dialog measures each step's rate afresh.
const DEM_READ_SHARE = 0.3

export function createProductRuns({
  activeRegion,
  putRasterProduct,
  dem,
  demSource,
  depthMapInput,
  effectiveFrameSpec,
  frameModelFor,
  frameStampOf,
  groundSource,
  images,
  imagesStore,
  isPersisting,
  log,
  mainSparseCloud,
  meshCloud,
  ortho,
  orthoSurfaces,
  projects,
  reconStatus,
  saveProductRecord,
  sparseCameras,
  withPreviewUrl,
  extractCloudPoints = null,
  validGeoref = null,
  clouds = null,
}) {
  // A run's Cancel rejects with an AbortError (computeClient.js cancelRun): a cancel,
  // logged as one, the status back to idle — not an error.
  const cancelled = (err, what, area = 'Products') => {
    if (!isAbort(err)) return false
    log(`${what} cancelled`, 'info', area)
    reconStatus.value = 'idle'
    return true
  }
  const logLine = log
  // How a DEM run reads its source cloud. A resident cloud whose full copy would be
  // large reads its octree too, when it has one: the grid needs no finer level than half
  // its cell, and a 95 M-point copy (2.3 GB) failed to allocate next to the cloud itself
  // (quarry, 2026-10-17). From the octree it reads at most `maxPoints`: three quarters of
  // the budget at what a point costs staged and binned by block (a grid past one plane
  // is built a 2048² block at a time, so the rest is ample), in chunks past one buffer's
  // wall. The octree's finest level holds most of a cloud, so a read that cannot take it
  // stops a level up at a quarter or an eighth of the points: with one Float64 buffer
  // (89 M points) and half the budget, a 242 M-point cloud gave its 2 m DEM 31 M
  // points and left half its cells empty, a 212 M-point one 47 M (2026-11-29).
  // `classified`: the DEM reads chosen classes (Ground only, Classes…), so an octree
  // without them cannot serve it. A cloud too large to stage from memory reads its
  // octree even while that is still being built: the read waits for it.
  function demStagePlan(src, settings, classified) {
    const budgetBytes = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
    const stageBytes = src.count * DEM_STAGE_BYTES_PER_POINT
    const needsOctree = src.count > MAX_FLOAT64_XYZ_POINTS || stageBytes > budgetBytes
    const octree = !!src.lod || (needsOctree && isPersisting())
    const octreeHasClasses = src.lod
      ? src.lod.layout?.attributes?.some((a) => a.name === 'classification')
      : !!src.attributes?.classification
    const fromOctree =
      isStreamed(src) ||
      (octree &&
        !!extractCloudPoints &&
        src.kind === 'dense' &&
        stageBytes > Math.min(budgetBytes / 4, 2 ** 30) &&
        (!classified || octreeHasClasses))
    const perPoint = DEM_STAGE_BYTES_PER_POINT + DEM_BIN_BYTES_PER_POINT
    return { budgetBytes, fromOctree, maxPoints: Math.floor((budgetBytes * 3) / 4 / perPoint) }
  }

  // Build a DEM from the densest available cloud, in the requested frame
  // (settings.crs: 'local' | 'project'). A new DEM invalidates the old ortho.
  // settings.points 'ground' builds a DTM from the ground class (LAS 2) of a
  // classified cloud instead, and 'classes' a DEM of the chosen classes (a canopy DSM).
  // A raster run's closing line (docs/conventions.md ▸ The console): its size, cell and time.
  // A tiled raster keeps a preview overview in width/height/gsd; its full size is
  // fullWidth/fullHeight/fullGsd.
  function rasterClosing(what, record, t0) {
    const unit = record.unit === 'model' ? 'model units' : (record.unit ?? '')
    const width = record.fullWidth ?? record.width
    const height = record.fullHeight ?? record.height
    const gsd = record.fullGsd ?? record.gsd
    log(
      `${what} "${record.name}": ${width.toLocaleString('en')} × ${height.toLocaleString('en')} cells` +
        `${gsd ? ` at ${gsd.toPrecision(3)} ${unit}` : ''} in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'success',
      'Products',
    )
  }

  async function generateDem(settings = {}, onProgress) {
    const tRun = performance.now()
    const sparse = mainSparseCloud.value
    const groundOnly = settings.points === 'ground'
    const classes = demPointClasses(settings)
    const classSet = classes ? new Set(classes) : null
    // What the points are, for the log: "ground", "high vegetation", "building + …".
    const what = classes ? demClassesLabel(classes) : ''
    const label = groundOnly ? 'DTM' : 'DEM'
    if (classes && !classes.length) {
      log('DEM: choose at least one class under Points', 'warn', 'Products')
      return
    }
    // Single source of truth for "which cloud" — the same getter the modal shows.
    const source = classes ? groundSource.value : demSource.value
    if (!source) {
      log(
        classes
          ? `${label}: classify the points of a dense cloud first (Tools ▸ Point Cloud ▸ Classify points)`
          : 'DEM: build a point cloud first',
        'warn',
        'Products',
      )
      return
    }
    const src = source.cloud
    log(
      `DEM: source is the ${source.kind} cloud` +
        `${source.name ? ` "${source.name}"` : ''} (${source.count.toLocaleString('en')} points)` +
        (source.kind === 'sparse'
          ? ' — cells are interpolated from tie points; build a dense cloud for a true surface'
          : ''),
      source.kind === 'sparse' ? 'warn' : 'info',
      'Products',
    )
    // Resolve the target frame through THE resolver — never independently. A
    // 'project' request fits/refits the georeference on demand; otherwise a valid
    // scale-bar fit still makes the local frame metric (with no CRS).
    const resolved = await effectiveFrameSpec({ crs: settings.crs })
    const frameSpec = resolved.frameSpec
    if (settings.crs && settings.crs !== 'local' && resolved.source !== 'georef') {
      log(
        'DEM: no georeference available — using the local frame' +
          (resolved.unit === 'm' ? ', scaled to metres by the scale bars' : ''),
        'warn',
        'Products',
      )
    }
    reconStatus.value = 'running'
    try {
      // Plain copy: cloud state is reactive (Vue proxies can't be cloned), and the
      // worker takes it by transfer. Only in-region points are copied, and the copy
      // is checked against the machine's memory budget (Settings ▸ Compute).
      const { budgetBytes, fromOctree, maxPoints } = demStagePlan(src, settings, !!classes)
      // A DEM in blocks may build them on several workers (runDem): the points are then
      // staged in shared memory, which every worker reads without a copy.
      const shared = POOL_SIZE > 2 && bigArrayCaps().shared
      const r = src.imported ? null : activeRegion()
      const streamed = isStreamed(src)
      const cls = classes && !fromOctree ? src.attributes.classification : null
      const inRegion = r ? (x, y, z) => regionContains(r, x, y, z) : null
      const inside = cls ? (x, y, z, i) => classSet.has(cls[i]) && (!inRegion || inRegion(x, y, z)) : inRegion
      // The bar: reading the octree (when the points come from it), then the grid, each
      // with its share; the steps list them.
      const readShare = fromOctree ? DEM_READ_SHARE : 0
      const steps = demSteps({ read: fromOctree })
      if (steps.length) onProgress?.(0, 1, msg('progress.label.readingOctree'), 0, 'read', steps)
      const gridProgress = progressShare(onProgress, readShare, 1 - readShare, 'grid')
      let staged
      if (fromOctree) {
        // From the octree (core/lod): down to half the cell size when one is set (finer
        // levels add nothing to a cell), within maxPoints (demStagePlan), the ground
        // class for a DTM, the region as the read box. The cell size
        // is in the output frame's units and the octree in the model's: a georeferenced
        // 10 m DEM of a TMA block (scale 3,339 m a unit) read 8,270 of 60 M points.
        const unitsPerModel = frameSpec?.scale > 0 ? frameSpec.scale : 1
        const minSpacing = settings.gsd > 0 ? settings.gsd / 2 / unitsPerModel : 0
        const { cloud: flat, plan } = await extractCloudPoints(
          src,
          {
            classes,
            fields: 'xyz',
            chunked: true,
            shared,
            maxPoints,
            minSpacing,
            ...(r ? { box: { min: [...r.min], max: [...r.max] } } : {}),
          },
          (d, t, lbl, f) => {
            const label = lodWait.value ? msg('progress.label.buildingOctree') : msg('progress.label.readingOctree')
            progressShare(onProgress, 0, readShare, 'read')(d, t, label, f)
          },
        )
        staged = { pos: flat.pos, count: flat.count, total: src.count }
        const unit = unitName(resolved.unit) ?? 'model units'
        const spacing = (v) => `${(v * unitsPerModel).toPrecision(3)} ${unit}`
        log(
          `${label}: read ${flat.count.toLocaleString('en')} ${what ? `${what} ` : ''}points ` +
            `of ${streamed ? 'the streamed cloud' : `the cloud's octree (${src.count.toLocaleString('en')} points)`} ` +
            (plan.complete ? '(every level of its octree)' : `down to ${spacing(plan.spacing)} spacing`),
          'info',
          'Products',
        )
        // The budget stopped the read above the spacing the cell needs: many cells get
        // no point of their own (a 2 m grid from a level at 12 m left half its cells empty).
        if (!plan.complete && minSpacing > 0 && plan.spacing > minSpacing)
          log(
            `${label}: the memory budget holds ${flat.count.toLocaleString('en')} of the cloud's ` +
              `${src.count.toLocaleString('en')} points, ${spacing(plan.spacing)} apart where the ` +
              `${spacing(2 * minSpacing)} cell needs ${spacing(minSpacing)}: cells between them are interpolated ` +
              'or stay empty. Raise the memory budget (Settings ▸ Compute) or build at a coarser cell size',
            'warn',
            'Products',
          )
        if (!flat.count)
          throw new Error(
            classes
              ? `the cloud has no ${what} points`
              : r
                ? 'no point of the source lies inside the region'
                : 'the cloud has no points',
          )
      } else
        staged = stageDemPoints(src.kind === 'dense' ? src : { count: src.points.length, pos: src.points.pos }, {
          budgetBytes,
          inside,
          shared,
        })
      if (cls)
        log(
          `${label}: ${staged.count.toLocaleString('en')} ${what} points of ${staged.total.toLocaleString('en')}`,
          'info',
          'Products',
        )
      else if (r && !fromOctree)
        log(
          `DEM: region keeps ${staged.count.toLocaleString('en')} of ${staged.total.toLocaleString('en')} points`,
          'info',
          'Products',
        )
      if (cls && !staged.count)
        throw new Error(r ? `no ${what} point lies inside the region` : `the cloud has no ${what} points`)
      if (r && !staged.count) throw new Error('no point of the source lies inside the region')
      const points = { pos: staged.pos, count: staged.count }
      const cameras = [...(sparse?.cameras ?? new Map()).entries()].map(([uuid, cam]) => ({
        uuid,
        R: cam.R.map((r) => [...r]),
        t: [...cam.t],
        K: { ...cam.K },
      }))
      // Fresh workers: idle ones keep their last run's garbage charged to the tab's
      // shared buffer pool (computeClient releaseIdleWorkers).
      releaseIdleWorkers()
      const grid = await runDem(
        {
          points,
          cameras,
          frame: frameSpec,
          settings: {
            ...settings,
            memBudgetBytes: budgetBytes,
            style: dem.value?.style ?? null,
            // The heights' datum, tagged in the GeoTIFF (geotiff.js geoKeysForEpsg).
            verticalDatum: resolved.source === 'georef' ? (resolved.verticalDatum ?? null) : null,
            // The workers that may build its blocks, besides the one that writes it.
            demShares: shared ? POOL_SIZE - 1 : 1,
          },
        },
        label,
        gridProgress,
      )
      // A new DEM is the main one; DEM ▸ Replace the main DEM puts it in that one's
      // place. Either way an ortho built on the old DEM stays, marked outdated.
      const record = putRasterProduct(
        withPreviewUrl({
          ...grid,
          kind: 'dem',
          createdAt: Date.now(),
          // The run's wall time, for the Quality Report's Runs.
          buildMs: Math.round(performance.now() - tRun),
          points: groundOnly ? 'ground' : classes ? 'classes' : 'all',
          ...(classes && !groundOnly ? { classes } : {}),
          // The cloud it was built from: Show information, and what makes it outdated.
          source: { id: src.id ?? null, name: source.name ?? null, kind: source.kind },
          ...(src.id ? { basedOn: [stampOf(src)] } : {}),
          // How gaps were filled, for the Quality Report's methods (core/help/methodsUsed.js).
          fillMethod: settings.fillMethod ?? DEM_DEFAULTS.fillMethod,
          frameStamp: frameStampOf(resolved),
          // Heights are in the georeference's vertical datum (georeferencing.js).
          ...(resolved.source === 'georef' ? { verticalDatum: resolved.verticalDatum } : {}),
        }),
        { replaceId: settings.replaceMain ? (dem.value?.id ?? null) : null },
      )
      saveProductRecord(record)
      reconStatus.value = 'done'
      rasterClosing(label, record, tRun)
    } catch (err) {
      if (cancelled(err, 'DEM')) return
      log(
        `DEM failed: ${bufferFailureText(err?.message ?? err, 'Lower the memory budget (Settings ▸ Compute) or build at a coarser GSD')}`,
        'error',
        'Products',
      )
      reconStatus.value = 'error'
    }
  }

  // The DEM on the pool. generateDem runs on one worker; a DEM in blocks whose points are
  // in shared memory comes back as `{ split }` (workers/ops/dem.js): that worker keeps the
  // GeoTIFF writer, the others take the blocks one at a time from a shared counter, so a
  // worker that finishes early takes the next, and each block goes back to the writer.
  async function runDem(input, label, onProgress) {
    const onLog = (m, l, c) => log(m, l, c ?? 'Products')
    const progress = (d, t, lbl, f) => onProgress?.(d, t, lbl, f)
    // Shared points are posted as they are; plain ones are the worker's (core/bigArray.js).
    const transfer = transferList(Array.isArray(input.points.pos) ? input.points.pos : [input.points.pos])
    const first = await workerGenerateDem(input, { transfer, onLog, onProgress: progress, worker: 0 })
    if (!first?.split) return first
    const { plan, geom, opts, nBlocks, workers } = first.split
    const next = new Int32Array(new SharedArrayBuffer(4))
    const blockLines = createBlockProgress(nBlocks, { prefix: `${label}: ` })
    let blocks = 0
    const adds = []
    const report = () =>
      onProgress?.(
        blocks,
        nBlocks,
        msg('progress.label.rasterGridAt', { at: blockLines.label() }),
        (0.95 * blocks) / nBlocks,
      )
    report()
    await Promise.all(
      Array.from({ length: workers }, (_, k) =>
        workerDemBlocks(input.points.pos, plan, geom, opts, next, {
          worker: k + 1,
          onBlock: (b) => {
            adds.push(workerDemCogAdd(b, { worker: 0 }))
            blocks++
            const line = blockLines.finished()
            if (line) log(line, 'info', 'Products')
            report()
          },
        }),
      ),
    )
    await Promise.all(adds)
    return workerDemFinish({ worker: 0, onLog, onProgress: progress })
  }

  // Build the surface payload for an ortho run: the height source the worker will
  // turn into a grid. `settings.surface` is one of orthoSurfaces' ids. Returns null
  // (after logging why) when the chosen surface isn't available.
  //
  // A mesh/plane surface needs a frame of its own — a DEM carries the one it was
  // built in, but there may be no DEM at all now. It's resolved exactly as
  // generateDem does, so the two products stay co-registered.
  // `quiet`: no log lines (the dialogs' size estimate builds the same payload).
  async function orthoSurfacePayload(settings, resolved, { quiet = false } = {}) {
    const log = quiet ? () => {} : logLine
    const id = settings.surface ?? 'dem'
    const opt = orthoSurfaces.value.find((s) => s.id === id)
    if (!opt) {
      log(`Orthophoto: unknown surface "${id}"`, 'warn', 'Products')
      return null
    }
    if (!opt.available) {
      log(`Orthophoto: ${render(opt.hint)}`, 'warn', 'Products')
      return null
    }

    if (id === 'dem') {
      const d = dem.value
      log('Orthophoto: surface is the DEM — cells the DEM has no height for stay transparent', 'info', 'Products')
      return {
        kind: 'dem',
        grid: {
          width: d.width,
          height: d.height,
          gsd: d.gsd,
          originX: d.originX,
          originY: d.originY,
          data: d.data,
          mask: d.mask,
          frame: d.frame,
          // A DEM past one plane (SAT-3): the worker reads the surface from its COG.
          ...(d.cog && {
            cog: d.cog,
            fullWidth: d.fullWidth,
            fullHeight: d.fullHeight,
            fullGsd: d.fullGsd,
            tileSize: d.tileSize,
          }),
        },
      }
    }

    let frameSpec = resolved.source === 'georef' ? resolved.frameSpec : null
    if (settings.crs && settings.crs !== 'local' && !frameSpec) {
      log('Orthophoto: no georeference available — using the local frame', 'warn', 'Products')
    }
    // Local frame: reuse the DEM's when it was built locally, so a mesh ortho lands
    // on the same grid origin as the DEM instead of a near-identical one of its own.
    // A bare { kind:'local' } / { kind:'scaled-local' } spec is only a REQUEST —
    // buildLocalFrame derives the up-vector from the scene, so cameras + points must
    // travel with it. A reused DEM descriptor is only valid at the SAME scale: a
    // refit since then means its metres are not these metres.
    if (!frameSpec) {
      const reusable = dem.value?.frame
      const sameKind = reusable?.kind === resolved.frameSpec.kind
      const sameScale =
        resolved.frameSpec.kind !== 'scaled-local' ||
        Math.abs((reusable?.scale ?? 0) - resolved.frameSpec.scale) < 1e-12
      frameSpec = sameKind && sameScale ? reusable : resolved.frameSpec
    }
    const surfSettings = { gsd: settings.surfaceGsd > 0 ? settings.surfaceGsd : 0, extent: settings.extent ?? 'core' }

    // Point sample from the densest cloud: the plane's fit input, and the local
    // frame's origin/PCA fallback. Subsampled — a plane needs spread, not every
    // point, and 25 M boxed {x,y,z} in the worker is the OOM we avoid everywhere.
    // A streamed cloud has no positions in memory (pos: null): its sample is read
    // from the octree's coarse levels instead.
    const src = demSource.value
    const cloud = src?.cloud ?? null
    const total = src?.count ?? 0
    const MAX_FIT = 200_000
    const strided = (srcPos, count) => {
      const stride = Math.max(1, Math.ceil(count / MAX_FIT))
      const m = count ? Math.ceil(count / stride) : 0
      const out = new Float64Array(m * 3)
      for (let i = 0, k = 0; i < count; i += stride, k++) {
        out[k * 3] = srcPos[i * 3]
        out[k * 3 + 1] = srcPos[i * 3 + 1]
        out[k * 3 + 2] = srcPos[i * 3 + 2]
      }
      return { pos: out, n: m }
    }
    let pos = new Float64Array(0),
      n = 0
    if (cloud && isStreamed(cloud)) {
      if (!extractCloudPoints) {
        log('Orthophoto: the point cloud is streamed from its octree and cannot be sampled here', 'warn', 'Products')
        return null
      }
      try {
        const { cloud: flat } = await extractCloudPoints(cloud, { fields: 'xyz', maxPoints: MAX_FIT })
        ;({ pos, n } = strided(flat.pos, flat.count))
      } catch (err) {
        log(`Orthophoto: reading a sample of the streamed cloud failed: ${err?.message ?? err}`, 'error', 'Products')
        return null
      }
    } else if (cloud) {
      const srcPos = cloud.kind === 'dense' ? cloud.pos : cloud.points?.pos
      if (srcPos) ({ pos, n } = strided(srcPos, total))
    }
    // A mesh surface with no cloud to sample: its own vertices place the frame.
    if (!n && id === 'mesh' && meshCloud.value?.pos) {
      const m = meshCloud.value
      ;({ pos, n } = strided(m.pos, m.nVerts ?? Math.floor(m.pos.length / 3)))
    }
    if (id !== 'mesh' && n < 3) {
      log('Orthophoto: a plane surface needs a point cloud to fit — build or import one first', 'warn', 'Products')
      return null
    }
    const cameras = [...sparseCameras.value.entries()].map(([uuid, cam]) => ({
      uuid,
      R: cam.R.map((r) => [...r]),
      t: [...cam.t],
      K: { ...cam.K },
    }))

    if (id === 'mesh') {
      const m = meshCloud.value
      log(
        `Orthophoto: surface is the mesh "${m.name ?? 'mesh'}" ` + `(${m.count.toLocaleString('en')} triangles)`,
        'info',
        'Products',
      )
      return {
        kind: 'mesh',
        frame: frameSpec,
        cameras,
        framePoints: pos,
        framePointCount: n,
        pos: m.pos,
        idx: m.idx,
        settings: surfSettings,
      }
    }

    log(
      `Orthophoto: surface is a plane fitted to the ${src.kind} cloud ` +
        `(${n.toLocaleString('en')} of ${total.toLocaleString('en')} points${isStreamed(cloud) ? ', from its octree' : ''})`,
      'info',
      'Products',
    )
    // The plane's fit points double as the local frame's — one sample, one array.
    return {
      kind: 'plane',
      frame: frameSpec,
      cameras,
      framePoints: pos,
      framePointCount: n,
      pos,
      count: n,
      settings: surfSettings,
    }
  }

  // The photos' GSD in the frame of an ortho surface (core/products/photoGsd.js), for
  // Ortho ▸ Auto: kept per model and frame, so the dialog's readout and the run get the
  // same number. `surface`: orthoSurfacePayload's (a DEM's grid carries its frame).
  let photoGsdMemo = { key: null, value: null }
  function orthoPhotoGsd(surface) {
    const sparse = mainSparseCloud.value
    const points = sparse?.points
    const spec = surface?.kind === 'dem' ? surface.grid?.frame : surface?.frame
    if (!points?.length || !points.vstart || !spec) return null
    const key = JSON.stringify([sparse.id ?? null, points.length, spec])
    if (photoGsdMemo.key === key) return photoGsdMemo.value
    const frame =
      surface.kind === 'dem'
        ? frameFromSpec(spec)
        : frameFromSpec(
            spec,
            surface.cameras ?? [],
            pointView({ pos: surface.framePoints, count: surface.framePointCount }),
          )
    let value
    try {
      value = photoGsd(sparseCameras.value, points, (p) => frame.fromSfm(p))
    } catch {
      value = null
    }
    photoGsdMemo = { key, value }
    return value
  }

  // Orthorectify a surface using the cached depth maps (occlusion via their depth
  // planes, colour from their RGB planes). Needs depth maps and a surface — which
  // is a DEM only when the user picks one (see orthoSurfaces).
  async function generateOrtho(settings = {}, onProgress) {
    const tRun = performance.now()
    const projectId = projects.currentProjectId,
      sparse = mainSparseCloud.value
    const stillCurrent = () => projectId === projects.currentProjectId && sparse === mainSparseCloud.value
    let input
    try {
      input = await depthMapInput()
    } catch (err) {
      log(`Orthophoto failed: ${err.message}`, 'error', 'Products')
      return
    }
    const { streamed } = input
    // A disabled image's map (core/imageEnabled.js) gives no colour.
    const off = disabledUuids(images.value)
    const maps = off.size ? input.maps.filter((m) => !off.has(m.uuid)) : input.maps
    if (maps.length < input.maps.length)
      log(
        `Orthophoto: ${pluralize(input.maps.length - maps.length, 'depth map')} of disabled images left out`,
        'info',
        'Products',
      )
    if (!maps.length) {
      log('Orthophoto: compute depth maps first', 'warn', 'Products')
      return
    }
    const resolved = await effectiveFrameSpec({ crs: settings.crs })
    const surface = await orthoSurfacePayload(settings, resolved)
    if (!surface) return
    reconStatus.value = 'running'
    try {
      const mapsPayload = streamed
        ? maps
        : maps.map((m) => ({
            uuid: m.uuid,
            width: m.width,
            height: m.height,
            K: m.K,
            R: m.R,
            t: m.t,
            depth: m.depth,
            cost: m.cost,
            rgb: m.rgb,
          }))
      // The source photo per map, for full-resolution colour (the depth maps then only
      // decide visibility): the same image + frame-model join dense used to build them.
      const imgByUuid = new Map(images.value.map((im) => [im.uuid, im]))
      const frameModel = frameModelFor.value
      // A rolling-shutter photo moves onto its principal row's pose, as dense read it.
      const rsWarps = sparse ? rollingShutterWarps(sparse.cameras, sparse.points) : new Map()
      const photos = []
      for (const m of maps) {
        // Waiting for photos still being prepared can be long: a Cancel stops it here.
        throwIfCancelled()
        const im = imgByUuid.get(m.uuid),
          cam = sparse?.cameras?.get(m.uuid)
        if (!im || !cam) continue
        try {
          await imagesStore.whenComputeReady(im)
        } catch {
          continue
        } // falls back to map colour
        const { dist, selfCal, fiducial, refraction } = frameModel(im)
        photos.push({
          uuid: m.uuid,
          name: im.name,
          url: computeSourceOf(im),
          K: { fx: cam.K.fx, fy: cam.K.fy, cx: cam.K.cx, cy: cam.K.cy },
          dist,
          selfCal,
          fiducial,
          rs: rsWarps.get(m.uuid) ?? null,
          refraction: refraction ?? null,
          exposure: exposureOf(im.meta),
        })
      }
      // The machine's memory gate (Settings ▸ Compute): the worker sizes its map/photo
      // cache from it and refuses, with the figures, a run whose working set exceeds it.
      // `pageBytes`: what the page itself holds in the tab's one buffer pool, so the cache
      // also leaves the tab room for it (a 98 M-point dense cloud is ~3 GB of it).
      const memBudgetBytes = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
      const pageBytes = pageBufferBytes() + (streamed ? 0 : mapsPayload.reduce((n, m) => n + bytesOf(m), 0))
      log(`Orthophoto: the open project holds ${formatBytes(pageBytes)} of buffers in this tab`, 'debug', 'Products')
      releaseIdleWorkers() // as for the DEM
      const res = await runOrtho(
        {
          surface,
          maps: mapsPayload,
          streamed,
          settings: { ...settings, memBudgetBytes, pageBytes, photoGsd: orthoPhotoGsd(surface) },
          images: photos,
        },
        onProgress,
      )
      if (!stillCurrent()) return
      // An ortho built ON the DEM inherits the DEM's recorded frame — its cells are
      // that grid's cells, so claiming today's frame would be a claim about a raster
      // this run never re-projected.
      // What the ortho was built from: its surface (the main DEM or mesh, or the cloud a
      // plane was fitted to) and the model whose photos coloured it — what makes it
      // outdated when one of them is rebuilt.
      const surfaceId = settings.surface ?? 'dem'
      const surfaceRecord =
        surfaceId === 'dem' ? dem.value : surfaceId === 'mesh' ? meshCloud.value : (demSource.value?.cloud ?? null)
      const basedOn = [surfaceRecord, sparse].filter((r) => r?.id).map(stampOf)
      // A new ortho is the main one; Orthophoto ▸ Replace the main orthophoto puts it
      // in that one's place.
      const record = putRasterProduct(
        withPreviewUrl({
          ...res,
          kind: 'ortho',
          createdAt: Date.now(),
          buildMs: Math.round(performance.now() - tRun),
          basedOn,
          // The mosaic's method, for the Quality Report (core/help/methodsUsed.js).
          method: {
            blend: settings.blend ?? ORTHO_DEFAULTS.blend,
            seamline: settings.seamline ?? ORTHO_DEFAULTS.seamline,
            seamBlend: settings.seamBlend ?? ORTHO_DEFAULTS.seamBlend,
            colourBalance: settings.colourBalance ?? ORTHO_DEFAULTS.colourBalance,
          },
          // Symbology carries over from the main ortho, like a GIS layer style (display only).
          ...(ortho.value?.style && { style: ortho.value.style }),
          frameStamp:
            (settings.surface ?? 'dem') === 'dem'
              ? (dem.value?.frameStamp ?? frameStampOf(resolved))
              : frameStampOf(resolved),
        }),
        { replaceId: settings.replaceMain ? (ortho.value?.id ?? null) : null },
      )
      saveProductRecord(record)
      reconStatus.value = 'done'
      rasterClosing('Orthophoto', record, tRun)
    } catch (err) {
      if (!stillCurrent()) return
      if (cancelled(err, 'Orthophoto')) return
      log(
        `Orthophoto failed: ${bufferFailureText(
          err?.message ?? err,
          'Build at a coarser GSD, or lower the memory budget (Settings ▸ Compute) so the photo cache leaves room for the rest of the tab',
        )}`,
        'error',
        'Products',
      )
      reconStatus.value = 'error'
    }
  }

  // The ortho on the pool. Over saved depth maps it is split: one worker surveys (gains,
  // seams), plans the groups and writes the GeoTIFF, the others each take a run of the
  // groups, their blocks passed on to the writer (workers/ops/ortho.js orthoPlan …).
  // The blocks are the bits one worker builds (core/products/ortho.js). Each worker gets
  // its share of the memory budget, so the plan may use fewer than asked. Resident maps
  // would be copied into every worker: those run whole on one, as does a pool of two.
  // settings.orthoWorkers: the most workers that take groups (default: the pool less one).
  async function runOrtho(input, onProgress) {
    const onLog = (m, l, c) => log(m, l, c ?? 'Products')
    const want = input.streamed ? Math.min(POOL_SIZE - 1, input.settings.orthoWorkers ?? Infinity) : 1
    // The steps; on one worker the worker tags its reports with them and gives each its
    // share of the bar (workers/ops/ortho.js).
    const steps = orthoSteps({ split: want >= 2, surface: input.surface?.kind === 'mesh' })
    onProgress?.(0, 1, msg('progress.label.orthorectifying'), 0, steps[0].id, steps)
    if (want < 2)
      return workerGenerateOrtho(input, {
        onLog,
        onProgress: (d, t, lbl, f, phase) => onProgress?.(d, t, lbl, f, phase),
      })
    const PLAN = 0.1 // the bar's share of the survey and plan
    const planProgress = progressShare(onProgress, 0, PLAN, 'orthoPlan')
    const { plan, shares, workers, width, height } = await workerOrthoPlan(
      { ...input, settings: { ...input.settings, orthoShares: want } },
      // The worker tags the survey as orthorectifying, as on one worker: here it is the plan.
      { onLog, worker: 0, onProgress: (d, t, lbl, f) => planProgress(d, t, lbl, f) },
    )
    const block = plan.blockSize ?? ORTHO_BLOCK
    const nBlocks = Math.ceil(width / block) * Math.ceil(height / block)
    // The log's progress lines, as one worker's run gives them (utils/blockProgress.js).
    const pacer = createLogPacer()
    const heartbeat = createStepProgress({ prefix: 'Orthophoto: ', unit: 'map visit', pacer })
    // Groups finish their blocks in bursts: the map visits give the time left.
    const blockLines = createBlockProgress(nBlocks, { prefix: 'Orthophoto: ', pacer, eta: false })
    // Visits done per call, for the heartbeat (less, per call, the visits of the groups
    // taken off its list); the bar follows the blocks received.
    const done = [],
      totals = [],
      taken = []
    let blocks = 0
    const report = () => {
      onProgress?.(
        blocks,
        nBlocks,
        `Orthorectifying… ${blocks} of ${pluralize(nBlocks, 'block')} on ${pluralize(shares.length, 'worker')}`,
        PLAN + ((0.95 - PLAN) * blocks) / nBlocks,
        'orthorectify',
      )
      const d = done.reduce((a, b) => a + b, 0),
        t = totals.reduce((a, b, c) => a + b - taken[c], 0)
      const line = t > 0 ? heartbeat.step(d, t) : null
      if (line) log(line, 'info', 'Products')
    }
    // Each worker starts on its own run of groups. Where the page can share memory, the
    // groups are claimed from one table (ortho.js `claims`): a worker that runs out takes
    // the back half of the unclaimed groups of the longest list, and the list's owner
    // skips what it took. Every group is built once, by whoever claims it first.
    const claims =
      typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated
        ? new Int32Array(new SharedArrayBuffer(4 * plan.groups))
        : null
    const lists = shares.map((list) => list)
    const adds = [],
      parts = []
    const runList = async (k, groupIndices) => {
      const c = done.length // = its index in lists
      done.push(0)
      totals.push(0)
      taken.push(0)
      const part = await workerOrthoShare(input, plan, groupIndices, workers, claims, {
        worker: k + 1,
        onLog,
        onProgress: (d, t) => {
          done[c] = d
          totals[c] = t
          report()
        },
        onBlock: (b) => {
          adds.push(workerOrthoCogAdd(b, { worker: 0 }))
          blocks++
          const line = blockLines.finished()
          if (line) log(line, 'info', 'Products')
          report()
        },
      })
      parts.push({ ...part, worker: k }) // a worker runs a list of its own, then any it takes
    }
    const steal = () => {
      let best = [],
        from = -1
      for (const [c, list] of lists.entries()) {
        const left = list.filter((gi) => Atomics.load(claims, gi) === 0)
        if (left.length > best.length) {
          best = left
          from = c
        }
      }
      if (!best.length) return null
      const more = best.slice(Math.floor(best.length / 2))
      taken[from] += more.reduce((n, gi) => n + plan.groupVisits[gi], 0)
      return more
    }
    let stolen = 0
    await Promise.all(
      shares.map(async (list, k) => {
        await runList(k, list)
        for (let more = claims && steal(); more; more = steal()) {
          lists.push(more)
          stolen += more.length
          await runList(k, more)
        }
      }),
    )
    if (stolen)
      log(`Orthophoto: ${pluralize(stolen, 'group')} offered to workers that finished early`, 'debug', 'Products')
    await Promise.all(adds)
    return workerOrthoFinish(parts, {
      onLog,
      worker: 0,
      onProgress: (d, t, lbl, f) => onProgress?.(d, t, lbl, 0.95 + 0.05 * (f ?? 0), 'write'),
    })
  }

  // ArrayBuffers the page holds for the project — clouds (and a sparse cloud's
  // columns), the mesh, the DEM plane, the reference rasters' decoded planes — which
  // share the tab's buffer pool with every worker (core/bufferLimit.js
  // TAB_BUFFER_POOL_BYTES).
  const bytesOf = (o) => {
    let n = 0
    if (o) for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) n += v.byteLength
    return n
  }
  function pageBufferBytes() {
    let n = 0
    for (const c of clouds?.value ?? []) n += bytesOf(c) + bytesOf(c.attributes) + bytesOf(c.points)
    return n + bytesOf(dem.value) + useExternalStore().heldBytes()
  }

  // ── Size before the run (the DEM / Orthophoto dialogs' readout) ───────────────
  // The raster a run with these settings would build, from a ≤ 200 k-point sample of
  // its source in the run's frame, through the same extent rule (dem.js coreExtent) and
  // grid arithmetic (core/products/rasterSize.js) as the worker. An ortho over the DEM
  // is exact; the rest is an estimate (`approx`), as close as the sample's extent and
  // density. → { width, height, gsd, unit, blocks, coarsened, requestedGsd, approx }
  //   | { unavailable: reason } | null (nothing to build from)
  const SIZE_SAMPLE = 200_000
  async function estimateRasterSize(kind, settings = {}) {
    const budgetBytes = settings.memBudgetBytes > 0 ? settings.memBudgetBytes : DEFAULT_BUDGET_BYTES
    if (kind === 'ortho' && (settings.surface ?? 'dem') === 'dem') {
      const d = dem.value
      if (!d) return null
      const photo = orthoPhotoGsd({ kind: 'dem', grid: { frame: d.frame } })
      const fit = orthoGridFor(orthoDemSurface(d, budgetBytes), { ...settings, photoGsd: photo })
      return (
        fit && {
          ...sizeOf(fit.geom, d.unit),
          coarsened: fit.coarsened,
          requestedGsd: fit.want,
          blocks: true,
          approx: false,
          auto: fit.auto,
          photoGsd: photo,
        }
      )
    }
    // A georeferenced product needs the fit; the estimate never runs one.
    if (settings.crs && settings.crs !== 'local' && validGeoref && validGeoref.value?.crs !== projects.currentCrs) {
      return { unavailable: msg('raster.sizeLater.georef') }
    }
    const basis = await sizeBasis(kind, settings, budgetBytes)
    if (!basis || basis.unavailable) return basis
    if (kind === 'dem') {
      const fit = demGridFor(basis.box, basis.count, settings)
      return (
        fit && {
          ...sizeOf(fit.geom, basis.unit),
          blocks: fit.blocks,
          coarsened: fit.coarsened,
          requestedGsd: fit.requestedGsd,
          approx: true,
          auto: fit.auto ? 'points' : null,
        }
      )
    }
    const fit = orthoGridFor(basis.surface, { ...settings, photoGsd: basis.photoGsd })
    return (
      fit && {
        ...sizeOf(fit.geom, basis.unit),
        coarsened: fit.coarsened,
        requestedGsd: fit.want,
        blocks: true,
        approx: true,
        auto: fit.auto,
        photoGsd: basis.photoGsd,
      }
    )
  }

  // What the sample gives an estimate, before any cell size: the DEM's box and staged
  // point count, or the mesh / plane surface's grid. Sampling (an octree read for a
  // streamed cloud) depends only on the source, frame, extent and points, so it is kept
  // per those and a cell-size edit re-runs only the grid arithmetic.
  let basisMemo = { key: null, value: null }
  async function sizeBasis(kind, settings, budgetBytes) {
    const classes = demPointClasses(settings)
    const src = kind === 'dem' ? (classes ? groundSource.value : demSource.value)?.cloud : demSource.value?.cloud
    const key = JSON.stringify([
      kind,
      settings.surface ?? null,
      settings.crs ?? null,
      settings.extent ?? null,
      settings.points ?? null,
      classes,
      settings.surfaceGsd ?? 0,
      kind === 'dem' ? budgetBytes : 0,
      src?.id ?? null,
      src?.count ?? 0,
      !!src?.lod,
      meshCloud.value?.id ?? null,
      dem.value?.createdAt ?? null,
      validGeoref?.value?.evidenceKey ?? null,
      mainSparseCloud.value?.id ?? null,
    ])
    if (basisMemo.key === key) return basisMemo.value
    const value = await computeSizeBasis(kind, settings, src, classes)
    basisMemo = { key, value }
    return value
  }

  async function computeSizeBasis(kind, settings, src, classes) {
    const resolved = await effectiveFrameSpec({ crs: settings.crs })
    const cameras = [...sparseCameras.value.values()]
    if (kind === 'dem') {
      if (!src) return null
      const sample = await demSample(src, classes)
      if (!sample) return { unavailable: msg('raster.sizeLater.sample') }
      if (!sample.n) return null
      const frame = frameFromSpec(resolved.frameSpec, cameras, pointView({ pos: sample.pos, count: sample.n }))
      const box = sampleBox(frame, sample.pos, sample.n, settings.extent)
      if (!box) return null
      // The run grids what it staged: every kept point, or from the octree at most maxPoints.
      const { fromOctree, maxPoints } = demStagePlan(src, settings, !!classes)
      const staged = fromOctree ? Math.min(sample.kept, maxPoints) : sample.kept
      return { box, count: staged * box.share, unit: resolved.unit }
    }
    // An ortho over a mesh or plane: that surface's grid, at its own auto cell.
    const payload = await orthoSurfacePayload(settings, resolved, { quiet: true })
    if (!payload) return null
    const frame = frameFromSpec(
      payload.frame,
      payload.cameras ?? [],
      pointView({ pos: payload.framePoints, count: payload.framePointCount }),
    )
    const isMesh = payload.kind === 'mesh'
    const nAll = isMesh ? Math.floor(payload.pos.length / 3) : payload.framePointCount
    const pts = isMesh ? stridedPos(payload.pos, nAll) : { pos: payload.framePoints, n: payload.framePointCount }
    const box = sampleBox(frame, pts.pos, pts.n, payload.settings?.extent)
    if (!box) return null
    // meshSurface / planeSurface: ≈ one vertex (fit point) per cell over the bounds, ≤ 4,096.
    const { minX, minY, maxX, maxY } = box.bounds
    const own =
      payload.settings?.gsd > 0 ? payload.settings.gsd : Math.sqrt(((maxX - minX) * (maxY - minY)) / Math.max(2, nAll))
    const surface = gridGeometry(minX, minY, maxX, maxY, own)
    return surface && { surface, unit: resolved.unit, photoGsd: orthoPhotoGsd(payload) }
  }

  const sizeOf = (g, unit) => ({ width: g.width, height: g.height, gsd: g.gsd, unit: unit ?? 'model' })

  function stridedPos(src, count, keep = null) {
    const stride = Math.max(1, Math.ceil(count / SIZE_SAMPLE))
    const out = new Float64Array(Math.ceil(count / stride) * 3)
    let k = 0,
      seen = 0
    for (let i = 0; i < count; i += stride) {
      seen++
      if (keep && !keep(src[i * 3], src[i * 3 + 1], src[i * 3 + 2], i)) continue
      out[k * 3] = src[i * 3]
      out[k * 3 + 1] = src[i * 3 + 1]
      out[k * 3 + 2] = src[i * 3 + 2]
      k++
    }
    return { pos: out.subarray(0, k * 3), n: k, keptShare: seen ? k / seen : 0 }
  }

  // A sample of what a DEM run stages (region, the chosen classes), in SfM coordinates,
  // and how many points the run keeps (`kept`). Null when the cloud has no positions here
  // and no octree to read.
  async function demSample(src, classes) {
    const r = src.imported ? null : activeRegion()
    const inRegion = r ? (x, y, z) => regionContains(r, x, y, z) : null
    if (isStreamed(src)) {
      if (!extractCloudPoints) return null
      const { cloud: flat, plan } = await extractCloudPoints(src, {
        classes,
        fields: 'xyz',
        maxPoints: SIZE_SAMPLE,
        ...(r ? { box: { min: [...r.min], max: [...r.max] } } : {}),
      })
      // The coarse levels thin the cloud uniformly, so the share the class and region
      // filters keep of the nodes read (`plan.estimate`, before them) is the cloud's.
      const share = plan?.estimate > 0 ? Math.min(1, flat.count / plan.estimate) : 1
      return { pos: flat.pos, n: flat.count, kept: Math.round(src.count * share) }
    }
    const pos = src.kind === 'dense' ? src.pos : src.points?.pos
    const count = src.kind === 'dense' ? src.count : src.points?.length
    if (!pos || !count) return null
    const cls = classes ? src.attributes?.classification : null
    const classSet = classes ? new Set(classes) : null
    const keep =
      cls || inRegion ? (x, y, z, i) => (!cls || classSet.has(cls[i])) && (!inRegion || inRegion(x, y, z)) : null
    const s = stridedPos(pos, count, keep)
    return { ...s, kept: Math.round(count * s.keptShare) }
  }

  // The sample in the frame, and the box a run grids: the extent rule (Dense core /
  // All points) as the worker's productBounds applies it, then the points inside. →
  // { minX, minY, maxX, maxY (the points inside), share (their fraction), bounds } | null
  function sampleBox(frame, sfmPos, n, extent) {
    const flat = new Float64Array(n * 3)
    for (let i = 0; i < n; i++) {
      const q = frame.fromSfm([sfmPos[i * 3], sfmPos[i * 3 + 1], sfmPos[i * 3 + 2]])
      flat[i * 3] = q[0]
      flat[i * 3 + 1] = q[1]
      flat[i * 3 + 2] = q[2]
    }
    const core = extent === 'all' ? null : coreExtent(flat, n)
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      inside = 0
    for (let i = 0; i < n; i++) {
      const x = flat[i * 3],
        y = flat[i * 3 + 1]
      if (core && (x < core.minX || x > core.maxX || y < core.minY || y > core.maxY)) continue
      inside++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    if (!(maxX > minX) || !(maxY > minY)) return null
    return { minX, minY, maxX, maxY, share: inside / n, bounds: core ?? { minX, minY, maxX, maxY } }
  }

  return {
    generateDem,
    orthoSurfacePayload,
    generateOrtho,
    estimateRasterSize,
  }
}
