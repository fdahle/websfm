// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/products: DEM, orthophoto, mesh, texture and point classes.
// As dense.js, it runs the app's own worker operations (src/workers/ops/) on the calling
// thread. A product with a `georeference` is in the coordinates of its survey, one without
// in the model's own, turned upright by its cameras.
import {
  CLASSIFY_POINTS_DEFAULTS,
  MESH_PRESETS,
  ORTHO_PRESETS,
  TEXTURE_PRESETS,
} from '../../../src/core/defaults.user.js'
import { MESH_TUNING } from '../../../src/core/tuning.js'
import { demRunSettings, meshRunSettings, orthoRunSettings, textureRunSettings } from '../../../src/core/runSettings.js'
import { stageDemPoints } from '../../../src/core/products/dem.js'
import { frameFromSpec } from '../../../src/core/products/frameSpec.js'
import { classifyCloudGround } from '../../../src/core/products/groundFilter.js'
import { decimateMesh as decimate } from '../../../src/core/products/meshDecimate.js'
import { photoGsd } from '../../../src/core/products/photoGsd.js'
import { pointView } from '../../../src/core/products/pointView.ts'
import { regionContains } from '../../../src/core/products/region.js'
import { makeDemOps } from '../../../src/workers/ops/dem.js'
import { makeMeshOps } from '../../../src/workers/ops/mesh.js'
import { makeOrthoOps } from '../../../src/workers/ops/ortho.js'
import { makeTextureOps } from '../../../src/workers/ops/texture.js'
import { solvedCamera } from './camera.js'
import { depthEntries } from './dense.js'
import { photoSource } from './photos.js'
import { pngBlob } from './png.js'
import { opContext, runtimeOf } from './run.js'

const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
const choice = (value, map, what) => {
  if (value != null && !Object.hasOwn(map, value))
    throw new RangeError(
      `${what} is ${Object.keys(map)
        .map((v) => `'${v}'`)
        .join(', ')}`,
    )
  return value == null ? {} : map[value]
}
const hooks = ({ onLog, onProgress }, phase) =>
  opContext({
    onLog,
    onProgress: (done, total, _label, fraction = done / Math.max(1, total), step = phase) => {
      if (Number.isFinite(fraction)) onProgress?.({ fraction, phase: step })
    },
  })

// ── Clouds, meshes and frames as the operations take them ──────────────────────

const cloudOf = (cloud) => {
  if (!(cloud?.count > 0) || !cloud.positions)
    throw new TypeError('This needs a point cloud: fuseDepthMaps() makes one')
  return { count: cloud.count, pos: cloud.positions, col: cloud.colors ?? null, nrm: cloud.normals ?? null }
}
const meshOf = (mesh) => {
  if (!mesh?.positions?.length || !mesh.indices?.length) throw new TypeError('This needs a mesh: buildMesh() makes one')
  return {
    nVerts: mesh.positions.length / 3,
    count: mesh.indices.length / 3,
    pos: mesh.positions,
    idx: mesh.indices,
    col: mesh.colors ?? null,
  }
}
const plainMesh = (m) => ({
  vertexCount: m.nVerts,
  triangleCount: m.count,
  positions: m.pos,
  indices: m.idx,
  colors: m.col ?? null,
})

const camerasOf = (model) => {
  if (!model?.cameras?.length) throw new TypeError('This needs the model reconstruct() returned')
  return model.cameras.map(({ id, R, t, K }) => ({ uuid: String(id), R, t, K }))
}
// The frame a product is made in: the survey's, or the model's own with its cameras' up.
const frameSpecOf = (georeference) =>
  georeference
    ? {
        kind: 'similarity',
        scale: georeference.scale,
        R: georeference.R,
        t: georeference.t,
        local: georeference.local ?? null,
        crs: georeference.epsg ? `EPSG:${georeference.epsg}` : 'local',
        unit: 'm',
        metresPerUnit: georeference.metresPerUnit ?? 1,
      }
    : { kind: 'local' }
const georeferenceOf = ({ georeference }, model) =>
  georeference === undefined ? (model?.georeference ?? null) : georeference

const FILLS = ['none', 'nearest', 'idw']
const checkFill = (fill) => {
  if (fill != null && !FILLS.includes(fill)) throw new RangeError(`fill is ${FILLS.map((v) => `'${v}'`).join(', ')}`)
}

// ── DEM ────────────────────────────────────────────────────────────────────────

/** A height grid of a point cloud, as DEM builds it. */
export async function buildDem({ cloud, model }, options = {}) {
  const src = cloudOf(cloud)
  const { gsd, longSide, aggregate, fill, fillRadius, fillHoles, extent, classes = null, region = null } = options
  const { memoryMB, settings = {} } = options
  checkFill(fill)
  if (classes && !cloud.classes) throw new TypeError('classes needs a classified cloud: classifyPoints() makes one')
  const wanted = classes && new Set(classes)
  const ui = given({ gsd, longSide, aggregate, fillMethod: fill, fillRadius, fillHoles, extent, ...settings })
  const run = demRunSettings({ ...ui, sizeBy: longSide > 1 ? 'px' : 'gsd' }, runtimeOf({ memoryMB }))
  const inside =
    wanted || region
      ? (x, y, z, i) => (!wanted || wanted.has(cloud.classes[i])) && (!region || regionContains(region, x, y, z))
      : null
  const { pos, count } = stageDemPoints(src, { budgetBytes: run.memBudgetBytes, inside })
  if (!count) throw new Error(`The cloud has no point ${classes ? 'of these classes' : 'in this region'}`)
  const { result: d } = await makeDemOps().generateDem(
    [
      {
        points: { pos, count },
        cameras: camerasOf(model),
        frame: frameSpecOf(georeferenceOf(options, model)),
        settings: { ...run, points: classes?.length === 1 && classes[0] === 2 ? 'ground' : 'all', previews: false },
      },
    ],
    hooks(options, 'dem'),
  )
  return {
    width: d.width,
    height: d.height,
    gsd: d.gsd,
    originX: d.originX,
    originY: d.originY,
    heights: d.data,
    support: d.support ?? null,
    min: d.zMin,
    max: d.zMax,
    crs: d.crs,
    unit: d.unit,
    frame: d.frame,
    full: d.cog
      ? { geotiff: d.cog, width: d.fullWidth, height: d.fullHeight, gsd: d.fullGsd, tileSize: d.tileSize }
      : null,
  }
}

const demGrid = (d) => {
  const mask = new Uint8Array(d.heights.length)
  for (let i = 0; i < mask.length; i++) mask[i] = Number.isNaN(d.heights[i]) ? 0 : 1
  const { width, height, gsd, originX, originY, frame, full } = d
  const cog = full && {
    cog: full.geotiff,
    fullWidth: full.width,
    fullHeight: full.height,
    fullGsd: full.gsd,
    tileSize: full.tileSize,
  }
  return { width, height, gsd, originX, originY, data: d.heights, mask, frame, ...cog }
}

// ── Orthophoto ─────────────────────────────────────────────────────────────────

const PLANE_POINTS = 200_000
// At most PLANE_POINTS of a cloud's or mesh's points, evenly taken.
function sampleOf(positions) {
  const n = positions.length / 3
  const stride = Math.max(1, Math.ceil(n / PLANE_POINTS))
  const out = new Float64Array(3 * Math.ceil(n / stride))
  for (let i = 0, k = 0; i < n; i += stride) for (let j = 0; j < 3; j++) out[k++] = positions[3 * i + j]
  return out
}

function surfaceOf(surface, model, options) {
  if (surface?.heights) return { kind: 'dem', grid: demGrid(surface) }
  const isMesh = !!surface?.indices
  if (!isMesh && !surface?.positions)
    throw new TypeError('surface is a DEM, a mesh, or a point cloud to lay a plane through')
  const pos = sampleOf(surface.positions)
  const base = {
    frame: frameSpecOf(georeferenceOf(options, model)),
    cameras: camerasOf(model),
    framePoints: pos,
    framePointCount: pos.length / 3,
    settings: { gsd: options.surfaceGsd > 0 ? options.surfaceGsd : 0, extent: options.extent ?? 'core' },
  }
  return isMesh
    ? { ...base, kind: 'mesh', pos: surface.positions, idx: surface.indices }
    : { ...base, kind: 'plane', pos, count: pos.length / 3 }
}

// What one photo pixel covers in the surface's frame (core/products/photoGsd.js), which
// decides the size of the orthophoto's cells when none is given.
function photosGsd(model, surface) {
  const { points, cameras } = model
  if (!points?.observations) return null
  const spec = surface.kind === 'dem' ? surface.grid.frame : surface.frame
  const at = surface.framePoints && pointView({ pos: surface.framePoints })
  const frame = frameFromSpec(spec, surface.cameras ?? [], at ?? [])
  const packed = {
    length: points.count,
    pos: points.positions,
    vstart: points.observations.start,
    vcam: points.observations.camera,
    viewUuids: cameras.map((c) => String(c.id)),
  }
  return photoGsd(new Map(camerasOf(model).map((c) => [c.uuid, c])), packed, (p) => frame.fromSfm(p))
}

/** The photos laid on a surface as one picture seen from straight above, as Orthophoto builds it. */
export async function buildOrthophoto({ surface, maps, model, photos }, options = {}) {
  const entries = depthEntries(maps)
  const { quality, gsd, longSide, blend, seamline, seamBlend, colorBalance, fill, fillRadius } = options
  const { memoryMB, settings = {} } = options
  checkFill(fill)
  const ground = surfaceOf(surface, model, options)
  const ui = given({ gsd, longSide, blend, seamline, seamBlend, colourBalance: colorBalance, fillMethod: fill })
  const run = orthoRunSettings(
    {
      ...choice(quality, { fast: ORTHO_PRESETS.low, best: ORTHO_PRESETS.medium }, 'quality'),
      ...ui,
      ...given({ fillRadius }),
      ...settings,
      sizeBy: longSide > 1 ? 'px' : 'gsd',
    },
    runtimeOf({ memoryMB }),
  )
  const byId = new Map(model.cameras.map((c) => [String(c.id), c]))
  const source = photos ? photoSource(photos, model.cameras) : null
  const images = source
    ? entries.map((m) => {
        const c = byId.get(m.uuid)
        if (!c) throw new Error(`The model has no camera for the depth map "${m.uuid}"`)
        return { ...solvedCamera(c), url: source.urlOf(c), selfCal: null }
      })
    : []
  const { result: o } = await makeOrthoOps({ rasterize: source?.rasterize }).generateOrtho(
    [
      {
        surface: ground,
        maps: entries,
        streamed: true,
        images,
        settings: { ...run, photoGsd: photosGsd(model, ground), pageBytes: 0, previews: false },
      },
    ],
    hooks(options, 'orthophoto'),
  )
  const labels = o.sourceIndex && {
    width: o.sourceIndex.width,
    height: o.sourceIndex.height,
    scale: o.sourceIndex.scale,
    ids: maps.map((m) => m.id),
    labels: o.sourceLabels,
  }
  return {
    width: o.width,
    height: o.height,
    gsd: o.gsd,
    originX: o.originX,
    originY: o.originY,
    crs: o.crs,
    unit: o.unit,
    frame: o.frame,
    coveredCells: o.covered,
    geotiff: o.cog,
    sources: labels || null,
  }
}

// ── Mesh ───────────────────────────────────────────────────────────────────────

const LEVELS = { low: MESH_PRESETS.low, medium: MESH_PRESETS.medium, high: MESH_PRESETS.high }

function inRegion({ count, pos, col, nrm }, region) {
  const keep = []
  for (let i = 0; i < count; i++) if (regionContains(region, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2])) keep.push(i)
  const take = (a) => {
    if (!a) return null
    const out = new a.constructor(3 * keep.length)
    keep.forEach((i, k) => out.set(a.subarray(3 * i, 3 * i + 3), 3 * k))
    return out
  }
  return { count: keep.length, pos: take(pos), col: take(col), nrm: take(nrm) }
}

/** A surface through a point cloud with normals, as Mesh builds it. */
export async function buildMesh(cloud, options = {}) {
  const src = cloudOf(cloud)
  if (!src.nrm) throw new TypeError('buildMesh needs the normals of the cloud')
  const { quality, depth, maxTriangles, trim, fillHoles, removeFloaters, region, settings = {}, memoryMB } = options
  choice(trim, MESH_TUNING.trimRatio, 'trim')
  const runtime = runtimeOf({ memoryMB })
  const { texture: _texture, ...run } = meshRunSettings(
    {
      ...choice(quality, LEVELS, 'quality'),
      ...given({ depth, maxTriangles, trim, fillHoles, removeFloaters }),
      ...settings,
    },
    { ...runtime, ramBudgetBytes: runtime.memBudgetBytes },
  )
  const dense = region ? inRegion(src, region) : src
  if (!dense.count) throw new Error('The cloud has no point in this region')
  const { result } = await makeMeshOps().meshify(
    [{ dense, settings: { ...run, mergeCell: cloud.spacing ?? 0 } }],
    hooks(options, 'mesh'),
  )
  if (!result.mesh?.nVerts) throw new Error('No surface came out of the cloud: try a lower depth, or check its normals')
  return plainMesh(result.mesh)
}

/** The mesh with fewer triangles, as Decimate does. */
export function decimateMesh(mesh, options = {}) {
  const { triangles, ratio = 0.25, keepBoundary = true, onLog } = options
  const { mesh: out } = decimate(
    meshOf(mesh),
    { ...(triangles > 0 ? { targetTriangles: triangles } : { targetRatio: ratio }), preserveBoundary: keepBoundary },
    (message, level = 'info') => onLog?.({ level, message }),
  )
  return plainMesh(out)
}

// A picture of the texture as JPEG, or as PNG where there is no canvas to make one.
async function encodePage({ data, width, height }, quality) {
  if (typeof OffscreenCanvas === 'undefined') return pngBlob({ data, width, height })
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0)
  return canvas.convertToBlob({ type: 'image/jpeg', quality })
}

/** The mesh coloured from the photos themselves, as Texture does. */
export async function textureMesh({ mesh, model, photos }, options = {}) {
  const { pos, idx, col } = meshOf(mesh)
  const { quality, pageSize, maxPages, maxScale, levelColors, unseen, useMasks, settings = {} } = options
  const { gpu = true, memoryMB, onProgress } = options
  const source = photoSource(photos, model.cameras)
  const run = {
    ...textureRunSettings(
      {
        ...choice(quality, TEXTURE_PRESETS, 'quality'),
        ...given({ pageSize, maxPages, maxScale, levelColours: levelColors, useMasks }),
        ...(unseen ? { unseen: unseen === 'color' ? 'colour' : unseen } : {}),
        ...settings,
      },
      runtimeOf({ memoryMB, gpu }),
    ),
    encodePage,
  }
  const views = model.cameras.map((c) => ({
    ...solvedCamera(c),
    url: source.urlOf(c),
    selfCal: null,
    mask: source.maskOf(c),
  }))
  const ops = makeTextureOps({ rasterize: source.rasterize })
  // The steps' shares of the progress, as in the app (stores/reconstruction/meshTexture.js).
  const step = (from, to, phase) =>
    opContext({
      onLog: options.onLog,
      onProgress: (d, t) => onProgress?.({ fraction: from + ((to - from) * d) / Math.max(1, t), phase }),
    })
  const runId = 'texture'
  const input = { runId, mesh: { pos: pos.slice(), idx: idx.slice(), col: col?.slice() ?? null }, views }
  const { result: begun } = await ops.textureBegin([{ ...input, settings: run }], step(0, 0, 'visibility'))
  const shared = { pos: begun.pos, idx: begun.idx, views, settings: { ...run, maxPages: begun.maxPages } }
  const { result: seen } = await ops.textureVisibility(
    [{ ...shared, viewList: views.map((_, i) => i) }],
    step(0, 0.55, 'visibility'),
  )
  const { result: plan } = await ops.textureLayout([{ runId, parts: [seen.part] }], step(0.55, 0.6, 'selection'))
  const { result: baked } = await ops.textureBake([{ ...shared, ...plan }], step(0.6, 0.95, 'bake'))
  await ops.textureBakeAdd([{ runId, list: baked.list, data: baked.data }])
  const { decoded, failed, obs } = baked
  const { result } = await ops.textureFinish(
    [{ runId, decoded, failed, obs: plan.sampling ? [obs] : [] }],
    step(0.95, 1, 'encode'),
  )
  onProgress?.({ fraction: 1, phase: 'encode' })
  const { data, pages, groups } = result.texture
  return {
    ...plainMesh(result.mesh),
    uvs: result.mesh.uv,
    texture: {
      pages: pages.map(({ width, height, offset, length, type }) => ({
        width,
        height,
        image: new Blob([data.subarray(offset, offset + length)], { type }),
      })),
      groups: groups.map(({ page, start, count }) => ({ page, start, count })),
    },
  }
}

// ── Point classes ──────────────────────────────────────────────────────────────

/** The cloud with a LAS class for every point, as Classify Points finds them. */
export function classifyPoints({ cloud, model }, options = {}) {
  const src = cloudOf(cloud)
  const georeference = georeferenceOf(options, model)
  if (!georeference)
    throw new Error('classifyPoints needs real metres: a model with a georeference, from positions or control points')
  const { groundOnly = false, memoryMB, settings = {}, onProgress, onLog } = options
  const s = { ...CLASSIFY_POINTS_DEFAULTS, ...settings }
  const { vegetation, lowVegetationMax, mediumVegetationMax, buildings, minBuildingHeight, minBuildingArea, ...cloth } =
    s
  const found = classifyCloudGround(src, frameFromSpec(frameSpecOf(georeference)), {
    ...cloth,
    metresPerUnit: georeference.metresPerUnit ?? 1,
    budgetBytes: runtimeOf({ memoryMB }).memBudgetBytes,
    aboveGround: groundOnly
      ? null
      : { vegetation, lowVegetationMax, mediumVegetationMax, buildings, minBuildingHeight, minBuildingArea },
    onLog: (message, level = 'info') => onLog?.({ level, message }),
    onProgress: (fraction) => onProgress?.({ fraction, phase: 'classes' }),
  })
  if (!found) throw new Error('No point of the cloud can be classified')
  return { ...cloud, classes: found.classes, heightAboveGround: found.heightAboveGround }
}
