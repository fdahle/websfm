// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The package's entry websfm-core/tools: what the app's Tools menu does to clouds, meshes and
// DEMs, through its own operation (src/workers/ops/cloud.js). Nothing changes its input. The
// mesh tools leave a texture out: texture the mesh they return.
import {
  CLEAN_MESH_DEFAULTS,
  CONTOUR_DEFAULTS,
  DISTANCE_DEFAULTS,
  FILTER_CLOUD_DEFAULTS,
  FILTER_CLOUD_PRESETS,
  ICP_DEFAULTS,
  NORMALS_DEFAULTS,
  SMOOTH_MESH_DEFAULTS,
} from '../../../src/core/defaults.user.js'
import { contoursToDxf as toDxf, contoursToGeoJSON, traceContours } from '../../../src/core/products/contours.js'
import { cameraCenter } from '../../../src/core/sfm/geometry.js'
import { makeCloudOps } from '../../../src/workers/ops/cloud.js'
import { opContext } from './run.js'

const cloudIn = (c) => {
  if (!(c?.count > 0) || !c.positions) throw new TypeError('This needs a point cloud: { count, positions }')
  const attributes = {
    ...(c.classes && { classification: c.classes }),
    ...(c.heightAboveGround && { heightAboveGround: c.heightAboveGround }),
  }
  return { count: c.count, pos: c.positions, col: c.colors ?? null, nrm: c.normals ?? null, attributes }
}
const cloudOut = (c) => ({
  count: c.count,
  positions: c.pos,
  colors: c.col ?? null,
  normals: c.nrm ?? null,
  ...(c.attributes?.classification && { classes: c.attributes.classification }),
  ...(c.attributes?.heightAboveGround && { heightAboveGround: c.attributes.heightAboveGround }),
})
const meshIn = (m) => {
  if (!m?.positions?.length || !m.indices?.length) throw new TypeError('This needs a mesh: { positions, indices }')
  const sizes = { nVerts: m.positions.length / 3, count: m.indices.length / 3 }
  return { kind: 'mesh', ...sizes, pos: m.positions, idx: m.indices, col: m.colors ?? null }
}
const meshOut = (m) => ({
  vertexCount: m.nVerts,
  triangleCount: m.count,
  positions: m.pos,
  indices: m.idx,
  colors: m.col ?? null,
})
const eitherIn = (x) => (x?.indices ? meshIn(x) : cloudIn(x))

const { editCloud, measureMesh: measure } = makeCloudOps()
async function edit(mode, clouds, settings, { onLog, onProgress } = {}) {
  const context = opContext({ onLog, onProgress: (_d, _t, _l, fraction) => onProgress?.({ fraction, phase: mode }) })
  const { result } = await editCloud([{ mode, clouds, settings }], context)
  if (result.error) throw new Error(result.error)
  return result
}

// ── Clouds ─────────────────────────────────────────────────────────────────────

/** The cloud without its outliers, and thinned to `spacing` when that is given. */
export async function filterCloud(cloud, options = {}) {
  const { strength = 'medium', spacing } = options
  if (!Object.hasOwn(FILTER_CLOUD_PRESETS, strength)) throw new RangeError("strength is 'light', 'medium' or 'strong'")
  const s = { ...FILTER_CLOUD_DEFAULTS, ...FILTER_CLOUD_PRESETS[strength] }
  const settings = {
    // Thinning first: the outlier test then looks at far fewer points.
    methods: spacing > 0 ? ['voxel', ...s.methods] : s.methods,
    sor: { k: s.sorK, stdRatio: s.sorStdRatio },
    voxel: { cell: spacing ?? 0 },
    isolated: { cell: s.isolatedCell, minNeighbors: s.isolatedMinNeighbors, maxSupport: s.isolatedMaxSupport },
  }
  return cloudOut((await edit('filter', [cloudIn(cloud)], settings, options)).cloud)
}

const box = ({ min, max }, { outside = false } = {}) => ({ min, max, invert: outside })

/** The points in a box, or outside it. */
export async function cropCloud(cloud, region, options = {}) {
  return cloudOut((await edit('crop', [cloudIn(cloud)], box(region, options), options)).cloud)
}

/** Several clouds as one. */
export async function mergeClouds(clouds, options = {}) {
  const { cell = 0 } = options
  return cloudOut((await edit('merge', clouds.map(cloudIn), { cell }, options)).cloud)
}

/** The cloud with normals from its own points, facing the cameras of `model`, or up. */
export async function estimateNormals(cloud, options = {}) {
  const { neighbors = NORMALS_DEFAULTS.k, model } = options
  const orient = model ? { kind: 'viewpoints', points: model.cameras.flatMap((c) => cameraCenter(c)) } : { kind: 'up' }
  return cloudOut((await edit('normals', [cloudIn(cloud)], { k: neighbors, orient }, options)).cloud)
}

/** Moves a cloud onto a reference it already lies near (ICP). */
export async function alignCloud(cloud, reference, options = {}) {
  const { maxDistance = 0, scale = false, settings = {} } = options
  const run = { ...ICP_DEFAULTS, maxDistance, estimateScale: scale, ...settings }
  const { cloud: out, extra } = await edit('icp', [cloudIn(cloud), eitherIn(reference)], run, options)
  return { cloud: cloudOut(out), ...extra }
}

/** How far each point is from another cloud or a mesh. */
export async function measureDistances(cloud, reference, options = {}) {
  const { maxDistance = DISTANCE_DEFAULTS.maxDistance, signed = DISTANCE_DEFAULTS.signed } = options
  const inputs = [cloudIn(cloud), eitherIn(reference)]
  const { cloud: out, extra } = await edit('distance', inputs, { maxDistance, signed }, options)
  const { mean, median, rms, p95Abs, validCount } = extra
  return { distances: out.attributes.distance, count: validCount, mean, median, rms, p95: p95Abs }
}

// ── Meshes ─────────────────────────────────────────────────────────────────────

/** The mesh without small pieces and long triangles, its small holes closed. */
export async function cleanMesh(mesh, options = {}) {
  const { maxHoleEdges, minFraction, settings = {} } = options
  const run = { ...CLEAN_MESH_DEFAULTS, ...settings }
  if (maxHoleEdges != null) run.maxHoleEdges = maxHoleEdges
  if (minFraction != null) run.minFraction = minFraction
  return meshOut((await edit('mesh-clean', [meshIn(mesh)], run, options)).cloud)
}

/** The mesh smoothed without shrinking (Taubin). */
export async function smoothMesh(mesh, options = {}) {
  const { iterations = SMOOTH_MESH_DEFAULTS.iterations } = options
  const run = { ...SMOOTH_MESH_DEFAULTS, iterations }
  return meshOut((await edit('mesh-smooth', [meshIn(mesh)], run, options)).cloud)
}

/** The triangles in a box, or outside it. */
export async function cropMesh(mesh, region, options = {}) {
  return meshOut((await edit('mesh-crop', [meshIn(mesh)], box(region, options), options)).cloud)
}

/** `count` points spread evenly over the mesh. */
export async function sampleMesh(mesh, options = {}) {
  const { count = 100_000 } = options
  return cloudOut((await edit('mesh-sample', [meshIn(mesh)], { count }, options)).cloud)
}

/** The mesh's area, its volume when it is closed, and what keeps it from being closed. */
export function measureMesh(mesh) {
  const { area, volume, watertight, boundaryEdges, nonManifoldEdges, components } = measure([meshIn(mesh)]).result
  return { area, volume, watertight, boundaryEdges, nonManifoldEdges, components }
}

// ── Contours ───────────────────────────────────────────────────────────────────

/** A DEM's contour lines, `interval` apart. */
export function traceContourLines(dem, options = {}) {
  const { interval, onLog, settings = {} } = options
  if (!dem?.heights) throw new TypeError('This needs a DEM: buildDem() makes one')
  const { indexEvery, smooth, generalize, minCells } = CONTOUR_DEFAULTS
  const run = { indexEvery, smooth, generalize, minCells, ...settings, interval }
  const { width, height, gsd, originX, originY, heights } = dem
  return traceContours({ width, height, gsd, originX, originY, data: heights }, run, (message, level = 'info') =>
    onLog?.({ level, message }),
  )
}
export const contoursToGeoJson = (contours, { crs = null } = {}) => contoursToGeoJSON(contours, { crs })
export const contoursToDxf = (contours) => toDxf(contours)
