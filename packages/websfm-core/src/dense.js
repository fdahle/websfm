// The package's entry websfm-core/dense: depth maps, the check across them and the dense
// cloud. It runs the app's own worker operations (src/workers/ops/dense.js) on the calling
// thread, with the finished maps held as Blobs where the app has files.
import { DEPTHMAP_DEFAULTS, DENSE_FUSE_DEFAULTS } from '../../../src/core/defaults.user.js'
import { depthRunSettings, denseRunSettings } from '../../../src/core/runSettings.js'
import { depthCoverage, serializeDepthMap } from '../../../src/core/dense/depthMapCodec.js'
import { readDepthFiles } from '../../../src/core/dense/depthFileReader.js'
import {
  depthMapSettings,
  depthRasterMasked,
  depthRunViews,
  holdToTextureLimit,
  planDepthRun,
  resolveDepthMethod,
} from '../../../src/core/dense/depthMap.js'
import { depthRunOrderFor } from '../../../src/core/dense/depthOrder.js'
import { asFloatNormals } from '../../../src/core/dense/octNormals.js'
import { distortionOf } from '../../../src/core/sfm/distortion.js'
import { makeDenseOps } from '../../../src/workers/ops/dense.js'
import { cameraInput } from './camera.js'
import { photoSource } from './photos.js'
import { opContext, runtimeOf } from './run.js'

const QUALITIES = ['low', 'medium', 'high', 'ultra']
const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
const oneOf = (value, list, what) => {
  if (value != null && !list.includes(value)) throw new RangeError(`${what} is ${list.map((v) => `'${v}'`).join(', ')}`)
  return value
}

/** A camera of the model as the operations take it, without its pixels. */
export const solvedCamera = (c) => ({
  uuid: String(c.id),
  name: c.name ?? String(c.id),
  R: c.R,
  t: c.t,
  K: c.K,
  dist: c.lens ? distortionOf(cameraInput({ lens: c.lens }, c.width, c.height).sensor) : null,
  width: c.width,
  height: c.height,
})

// The sparse points and which photo sees them (core/dense/sparseInput.js). Copies: the
// operations read them only, but a run may hold them past the caller's next step.
function sparseOf({ cameras, points }) {
  const { start, camera } = points.observations
  return {
    n: points.count,
    pos: Float64Array.from(points.positions),
    vstart: Uint32Array.from(start),
    vcam: Uint32Array.from(camera),
    viewUuids: cameras.map((c) => String(c.id)),
  }
}

// ── Depth maps as the caller holds them ↔ the app's saved ones ─────────────────
// A map's planes are Blobs (or Files: a caller may write them to disk and pass those back).

const toEntry = (m) => ({
  uuid: String(m.id),
  name: m.name ?? String(m.id),
  width: m.width,
  height: m.height,
  K: m.K,
  R: m.R,
  t: m.t,
  validPx: m.validPixels,
  depthMin: m.depthRange?.[0] ?? null,
  depthMax: m.depthRange?.[1] ?? null,
  depthMedian: m.medianDepth ?? null,
  files: { depth: m.files.depth, cost: m.files.cost, rgb: m.files.colors, nrm: m.files.normals ?? null },
})
export const depthEntries = (maps) => {
  if (!Array.isArray(maps) || !maps.length) throw new TypeError('This needs the depth maps depthMaps() returned')
  return maps.map(toEntry)
}

const blob = (buffer) => (buffer ? new Blob([buffer]) : null)
const coverage = (c) => ({
  validPixels: c.validPx,
  depthRange: c.validPx ? [c.depthMin, c.depthMax] : null,
  medianDepth: c.depthMedian,
})

function fromRun(map, camera) {
  const { meta, buffers } = serializeDepthMap(map)
  return {
    id: camera.id,
    name: camera.name,
    width: meta.width,
    height: meta.height,
    K: meta.K,
    R: meta.R,
    t: meta.t,
    ...coverage(meta),
    files: {
      depth: blob(buffers.depth),
      cost: blob(buffers.cost),
      normals: blob(buffers.nrm),
      colors: blob(buffers.rgb),
    },
  }
}

/** A map's values as arrays. */
export async function readDepthMap(map) {
  const { depth, cost, rgb, normals } = await readDepthFiles(toEntry(map))
  return { width: map.width, height: map.height, depth, cost, colors: rgb, normals: normals && asFloatNormals(normals) }
}

// ── Runs ───────────────────────────────────────────────────────────────────────

/** Drop from each map what the others contradict, as the last step of Depth Maps. */
export async function filterDepthMaps(maps, options = {}) {
  const entries = depthEntries(maps)
  const { minConsistent, scene, settings = {}, memoryMB, onProgress, onLog } = options
  const run = {
    ...depthRunSettings(given({ minConsistent, ...settings }), runtimeOf({ memoryMB })),
    sceneType: oneOf(scene, ['aerial', 'object'], 'scene') ?? null,
  }
  const out = new Map()
  await makeDenseOps({}).filterDepthMaps(
    [{ maps: entries, settings: run }],
    opContext({
      onLog,
      onProgress: (_d, _t, _label, fraction) => onProgress?.({ fraction, phase: 'filter' }),
      onEvent: (event, [m]) => {
        if (event === 'filtered') out.set(m.uuid, m.depth)
      },
    }),
  )
  return maps.map((m) => {
    const depth = out.get(String(m.id))
    return { ...m, ...coverage(depthCoverage(depth)), files: { ...m.files, depth: blob(depth) } }
  })
}

// The working size within the memory (core/dense/depthMap.js planDepthRun), as the app's
// Depth Maps picks it: { maxDim, tilePx }.
function planRun({ images, sparse, run, longSide, gpu, only }, onLog) {
  const { maxSources, minAngleDeg } = depthMapSettings(run)
  const nSources = Math.min(16, maxSources)
  const { uses } = depthRunOrderFor(
    images,
    depthRunViews({ images, sparse, maxSources: nSources, minAngleDeg, ...(only ? { order: only } : {}) }).uses,
  )
  const quality = run.quality ?? DEPTHMAP_DEFAULTS.quality
  const fit = planDepthRun({
    quality,
    maxDim: run.maxDim > 0 ? run.maxDim : null,
    budget: run.memBudgetBytes,
    sizes: images.map((im) => ({ width: im.width, height: im.height, masked: depthRasterMasked(im) })),
    uses,
    backend: gpu ? 'gpu' : 'wasm',
    texLimit: gpu?.maxTextureDim ?? null,
    nSources,
    geomConsistency: run.geomConsistency !== false,
    full: run.planarPrior || run.geomPass,
  })
  if (!fit)
    throw new RangeError('The depth maps do not fit in memory even at low quality: raise memoryMB or use fewer photos')
  if (fit.reduced)
    onLog?.({
      level: 'warn',
      message: `Depth maps: '${quality}' does not fit in memoryMB, so they are at most ${fit.maxDim} px`,
    })
  const wanted = longSide ? Math.min(fit.maxDim, longSide) : fit.maxDim
  const { maxDim } = fit.tilePx ? { maxDim: wanted } : holdToTextureLimit(wanted, longSide, gpu?.maxTextureDim)
  return { maxDim, tilePx: fit.tilePx }
}

/** Depth maps of a solved model's photos, as Depth Maps computes them. */
export async function depthMaps({ model, photos }, options = {}) {
  if (!model?.cameras?.length || !model.points?.observations)
    throw new TypeError('depthMaps needs the model reconstruct() returned')
  const { quality, maxSize, method, maxSources, minConsistent, only = null, region = null } = options
  const { scene = null, gpu: useGpu = true, memoryMB, settings = {}, onProgress, onLog } = options
  oneOf(quality, QUALITIES, 'quality')
  oneOf(method, ['auto', 'full', 'fast'], 'method')
  oneOf(scene, ['aerial', 'object'], 'scene')
  const { cameras } = model
  const source = photoSource(photos, cameras)
  const images = cameras.map((c) => ({ ...solvedCamera(c), url: source.urlOf(c), mask: source.maskOf(c) }))
  const byId = new Map(cameras.map((c, i) => [String(c.id), i]))
  const refs = only?.map((id) => {
    if (!byId.has(String(id))) throw new Error(`The model has no camera "${id}"`)
    return byId.get(String(id))
  })
  const sparse = sparseOf(model)
  const ops = makeDenseOps({ rasterize: source.rasterize })

  const backend = useGpu ? (await ops.depthBackend()).result : null
  const gpu = backend?.gpu ? backend : null
  const ui = given({ quality, maxDim: maxSize, method, maxSources, minConsistent, ...settings })
  const run = { ...depthRunSettings(ui, runtimeOf({ memoryMB, gpu: !!gpu })), sceneType: scene, region }
  const full = resolveDepthMethod(run.method, !!gpu) === 'full'
  if (full && refs) throw new Error("only needs method: 'fast': the full method reads every photo's first map")
  run.viewSelection ??= full ? 'acmh' : 'bestk'
  run.planarPrior ??= full
  run.geomPass ??= full
  // Without shared memory there are no threads to start (Node, a page that is not isolated).
  if (globalThis.crossOriginIsolated !== true) run.cpuDepthThreads = 0
  Object.assign(run, planRun({ images, sparse, run, longSide: source.longSide, gpu, only: refs }, onLog), {
    streamMaps: true,
    previews: false,
  })

  const passes = run.geomPass && cameras.length > 1 ? ['maps', 'refine'] : ['maps']
  const filter = run.geomConsistency !== false && !refs
  const share = (filter ? 0.9 : 1) / passes.length
  let maps = []
  for (const [k, phase] of passes.entries()) {
    const made = new Map()
    const geomFrom = k ? { geomFrom: maps.map(toEntry) } : {}
    await ops.computeDepthMaps(
      [{ images, sparse, ...(refs ? { refs } : {}), settings: run, ...geomFrom }],
      opContext({
        onLog,
        onProgress: (done, total) => onProgress?.({ fraction: share * (k + done / Math.max(1, total)), phase }),
        onEvent: (event, [m]) => {
          if (event === 'map') made.set(m.uuid, fromRun(m, cameras[byId.get(m.uuid)]))
        },
      }),
    )
    // In the model's order whatever order they were made in, which fusion depends on. A photo
    // the second pass left out keeps its first map.
    const before = new Map(maps.map((m) => [String(m.id), m]))
    maps = cameras.map((c) => made.get(String(c.id)) ?? before.get(String(c.id))).filter(Boolean)
  }
  if (!maps.length) throw new Error('No photo has a depth map: none shares enough sparse points with another')
  if (!filter) return maps
  return filterDepthMaps(maps, {
    scene,
    memoryMB,
    settings: ui,
    onLog,
    onProgress: ({ fraction, phase }) => onProgress?.({ fraction: 0.9 + 0.1 * fraction, phase }),
  })
}

/** The depth maps merged into one cloud, as Dense Cloud does. */
export async function fuseDepthMaps(maps, options = {}) {
  const entries = depthEntries(maps)
  const { step, minViews, maxCost, depthTolerance, position, removeIsolated, region = null } = options
  const { scene = null, memoryMB, settings = {}, onProgress, onLog } = options
  oneOf(position, ['auto', 'own', 'mean'], 'position')
  oneOf(scene, ['aerial', 'object'], 'scene')
  const depthTolPct = depthTolerance == null ? undefined : 100 * depthTolerance
  const own = given({ step, depthTolPct, position, removeIsolated })
  const run = {
    ...denseRunSettings({ ...DENSE_FUSE_DEFAULTS, ...own }, runtimeOf({ memoryMB })),
    minViews: minViews ?? null,
    maxCost: maxCost ?? null,
    sceneType: scene,
    region,
    ...settings,
  }
  let problem = null
  const { result } = await makeDenseOps({}).densify(
    [{ maps: entries, streamed: true, settings: run }],
    opContext({
      onLog: (e) => {
        if (e.level === 'error') problem = e.message
        onLog?.(e)
      },
      onProgress: (_d, _t, _label, fraction, phase) => {
        if (Number.isFinite(fraction)) onProgress?.({ fraction, phase: phase ?? 'fuse' })
      },
    }),
  )
  if (result.refused) throw new RangeError(`The dense cloud does not fit in memory: ${problem ?? 'raise memoryMB'}`)
  const { count, pos, col, nrm } = result.cloud
  return {
    count,
    positions: pos.subarray(0, 3 * count),
    colors: col.subarray(0, 3 * count),
    normals: nrm.subarray(0, 3 * count),
    spacing: result.summary?.mergeCell ?? null,
  }
}
