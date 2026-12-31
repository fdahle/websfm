// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Mesh generation (screened Poisson) — pure, no Vue/Pinia/OPFS/DOM. A products-stage
// concern like dem.js / ortho.js. Takes the flat dense cloud (pos/col/nrm), runs the
// wasm Poisson solver (injected — the worker wires the real one; tests pass a stub),
// parses its flat byte buffer, and transfers colour from the dense cloud onto the new
// Poisson vertices. Everything stays flat typed arrays (no per-vertex objects).

import { MESH_DEFAULTS } from '../defaults.user.js'
import { MESH_TUNING } from '../tuning.js'
import { removeIsolated } from './cloudEdit.js'
import { createCellIndex } from './cellIndex.js'
import { pluralize } from '../textFormat.js'
import { localArray } from '../bigArray.js'
import {
  TRIM_DENSITY_BACKOFF,
  cutToCore,
  dropSmallPieces,
  nodesPerSample,
  planMeshTiles,
  poissonGrid,
  stitchTiles,
  supportMedian,
  tileInput,
} from './meshTiles.js'

// Parse the wasm byte buffer into typed arrays. Layout (little-endian):
//   header [u32 nVerts, u32 nTris] + f32 positions (3·nVerts) + u32 indices (3·nTris).
// Returns { nVerts, nTris, pos:Float32Array(3·nVerts), idx:Uint32Array(3·nTris) }.
// Byte offsets are 4-aligned throughout, so typed-array views over the buffer are safe.
export function parseMeshBuffer(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (u8.byteLength < 8) return { nVerts: 0, nTris: 0, pos: new Float32Array(0), idx: new Uint32Array(0) }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
  const nVerts = dv.getUint32(0, true)
  const nTris = dv.getUint32(4, true)
  const posStart = u8.byteOffset + 8
  const idxStart = posStart + nVerts * 3 * 4
  // Copy out (slice) so the returned arrays own their memory independent of `bytes`.
  const pos = new Float32Array(u8.buffer.slice(posStart, posStart + nVerts * 3 * 4))
  const idx = new Uint32Array(u8.buffer.slice(idxStart, idxStart + nTris * 3 * 4))
  return { nVerts, nTris, pos, idx }
}

// Cell-grid geometry of a flat position buffer at `cell`, for numeric key packing —
// `{ bx, by, bz, nx, ny, nz, packed }`: the base cell index per axis and the per-axis
// cell counts the `(dix·ny+diy)·nz+diz` packing multiplies by. One cell of padding each
// side means a coordinate just past the measured bound still packs to a unique in-range
// key. `packed` is false when the cell count product would exceed float64's exact
// integer range (an enormous extent against a tiny cell) — the callers then fall back
// to string keys, since a silently-colliding key is worse than a slow one.
function packingFor(pos, cell) {
  const inv = 1 / cell
  const n = pos.length / 3
  if (!(n > 0)) return { bx: 0, by: 0, bz: 0, nx: 1, ny: 1, nz: 1, packed: true }
  let ix0 = Infinity,
    iy0 = Infinity,
    iz0 = Infinity
  let ix1 = -Infinity,
    iy1 = -Infinity,
    iz1 = -Infinity
  for (let i = 0; i < n; i++) {
    const kx = Math.floor(pos[i * 3] * inv)
    const ky = Math.floor(pos[i * 3 + 1] * inv)
    const kz = Math.floor(pos[i * 3 + 2] * inv)
    if (kx < ix0) ix0 = kx
    if (kx > ix1) ix1 = kx
    if (ky < iy0) iy0 = ky
    if (ky > iy1) iy1 = ky
    if (kz < iz0) iz0 = kz
    if (kz > iz1) iz1 = kz
  }
  const nx = ix1 - ix0 + 3,
    ny = iy1 - iy0 + 3,
    nz = iz1 - iz0 + 3
  return {
    bx: ix0 - 1,
    by: iy0 - 1,
    bz: iz0 - 1,
    nx,
    ny,
    nz,
    packed: Number.isFinite(nx * ny * nz) && nx * ny * nz <= Number.MAX_SAFE_INTEGER,
  }
}

// createCellIndex's get/set over a Map, for string keys (an extent too large to pack).
function mapIndex() {
  const m = new Map()
  return {
    get: (k, missing) => m.get(k) ?? missing,
    set: (k, v) => {
      m.set(k, v)
    },
  }
}

// Cell key for `pack`: the packed number, or the legacy string when packing would not
// stay float64-exact. `dix/diy/diz` are offsets already rebased by `bx/by/bz`.
function cellKey(pack, dix, diy, diz) {
  return pack.packed ? (dix * pack.ny + diy) * pack.nz + diz : `${dix},${diy},${diz}`
}

// Build a voxel hash of a flat dense cloud at `cell`: numeric packed key → index of a
// representative point in that cell (last writer wins; colour is averaged upstream by
// fusion, so any occupant is fine). Same floor(coord/cell) anchoring as the fusion
// accumulator, and the same numeric `(dix·ny+diy)·nz+diz` key packing — a dense cloud
// is millions of points, and a template-string key allocates a string per point.
function buildColorGrid(pos, cell, pack) {
  const inv = 1 / cell
  const { bx, by, bz } = pack
  const grid = new Map()
  const n = pos.length / 3
  for (let i = 0; i < n; i++) {
    const dix = Math.floor(pos[i * 3] * inv) - bx
    const diy = Math.floor(pos[i * 3 + 1] * inv) - by
    const diz = Math.floor(pos[i * 3 + 2] * inv) - bz
    grid.set(cellKey(pack, dix, diy, diz), i)
  }
  return grid
}

// Colour each mesh vertex from the nearest occupied dense-cloud cell. For each vertex
// we scan a (2r+1)³ neighbourhood of cells and pick the nearest dense point by true
// distance; a vertex with no dense point in range gets the gray fallback (counted).
// Returns { col:Uint8Array(3·nVerts), misses, missed:Uint8Array(nVerts) } (1 = gray fallback).
export function transferVertexColors(meshPos, dense, cell, opts = {}) {
  const { searchRadius = MESH_TUNING.colorSearchRadius, grayFallback = MESH_TUNING.grayFallback } = opts
  const nVerts = meshPos.length / 3
  const col = new Uint8Array(nVerts * 3)
  const missed = new Uint8Array(nVerts)
  const dpos = dense.pos
  const dcol = dense.col
  if (!dpos || !dcol || !(cell > 0)) {
    for (let i = 0; i < nVerts; i++) {
      col[i * 3] = grayFallback[0]
      col[i * 3 + 1] = grayFallback[1]
      col[i * 3 + 2] = grayFallback[2]
    }
    return { col, misses: nVerts, missed: missed.fill(1) }
  }
  const pack = packingFor(dpos, cell)
  const { bx, by, bz, nx, ny, nz } = pack
  const inv = 1 / cell
  // Every in-range cell of each vertex's (2r+1)³ neighbourhood, in vertex order.
  // Poisson extrapolates past the cloud, so a mesh vertex can sit outside the packed
  // range: skip rather than let the key alias onto an unrelated cell — out of range
  // genuinely means "no dense point here".
  // A vertex without a finite position has no cells: a NaN passes every range test below
  // and, never equal to itself, would go into the index as a new key each time, all on one
  // slot (a run that grows by 27 per such vertex, so the colouring never ends).
  const eachCell = (v, visit) => {
    const cx = Math.floor(meshPos[v * 3] * inv),
      cy = Math.floor(meshPos[v * 3 + 1] * inv),
      cz = Math.floor(meshPos[v * 3 + 2] * inv)
    if (!(Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz))) return
    for (let dz = -searchRadius; dz <= searchRadius; dz++) {
      const diz = cz + dz - bz
      if (diz < 0 || diz >= nz) continue
      for (let dy = -searchRadius; dy <= searchRadius; dy++) {
        const diy = cy + dy - by
        if (diy < 0 || diy >= ny) continue
        for (let dx = -searchRadius; dx <= searchRadius; dx++) {
          const dix = cx + dx - bx
          if (dix < 0 || dix >= nx) continue
          visit(cellKey(pack, dix, diy, diz))
        }
      }
    }
  }
  // Cell → representative dense point, for the cells the vertices read only: indexing
  // the whole cloud overflowed a Map at 2^24 cells (a 29 M-point quarry cloud). Points
  // stream in index order and the last one in a cell wins — what Map.set did over the
  // whole cloud, so the colours are unchanged. String keys (an extent too large to
  // pack) keep the whole-cloud Map: they only arise at sizes a Map still holds.
  let grid
  if (pack.packed) {
    grid = createCellIndex(nVerts * 4)
    for (let v = 0; v < nVerts; v++)
      eachCell(v, (k) => {
        if (grid.get(k, -2) === -2) grid.set(k, -1)
      })
    const nd = dpos.length / 3
    for (let i = 0; i < nd; i++) {
      grid.update(
        cellKey(
          pack,
          Math.floor(dpos[i * 3] * inv) - bx,
          Math.floor(dpos[i * 3 + 1] * inv) - by,
          Math.floor(dpos[i * 3 + 2] * inv) - bz,
        ),
        i,
      )
    }
  } else {
    const all = buildColorGrid(dpos, cell, pack)
    grid = { get: (k, missing) => all.get(k) ?? missing }
  }
  let misses = 0
  for (let v = 0; v < nVerts; v++) {
    const vx = meshPos[v * 3],
      vy = meshPos[v * 3 + 1],
      vz = meshPos[v * 3 + 2]
    let bestI = -1,
      bestD2 = Infinity
    eachCell(v, (key) => {
      const idx = grid.get(key, -1)
      if (idx < 0) return
      const ex = dpos[idx * 3] - vx,
        ey = dpos[idx * 3 + 1] - vy,
        ez = dpos[idx * 3 + 2] - vz
      const d2 = ex * ex + ey * ey + ez * ez
      if (d2 < bestD2) {
        bestD2 = d2
        bestI = idx
      }
    })
    const o = v * 3
    if (bestI >= 0) {
      col[o] = dcol[bestI * 3]
      col[o + 1] = dcol[bestI * 3 + 1]
      col[o + 2] = dcol[bestI * 3 + 2]
    } else {
      col[o] = grayFallback[0]
      col[o + 1] = grayFallback[1]
      col[o + 2] = grayFallback[2]
      misses++
      missed[v] = 1
    }
  }
  return { col, misses, missed }
}

// Bounding-box max extent of a flat position buffer (world units). 0 for an empty/flat
// cloud. Used to size the octree leaf cell and the input downsample.
function maxExtent(pos) {
  const n = pos.length / 3
  if (n === 0) return 0
  let minx = Infinity,
    miny = Infinity,
    minz = Infinity
  let maxx = -Infinity,
    maxy = -Infinity,
    maxz = -Infinity
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2]
    if (x < minx) minx = x
    if (x > maxx) maxx = x
    if (y < miny) miny = y
    if (y > maxy) maxy = y
    if (z < minz) minz = z
    if (z > maxz) maxz = z
  }
  return Math.max(maxx - minx, maxy - miny, maxz - minz)
}

// World-unit voxel cell for the Poisson INPUT downsample at a given octree `depth`. A
// depth-D octree resolves nothing finer than one leaf cell (extent / 2^D), so we thin the
// input to ≈ `leafCellsPerPoint` leaf cells per point. Returns 0 (⇒ no downsample) for a
// degenerate cloud or non-positive depth.
export function meshInputCell(pos, depth, leafCellsPerPoint = 1) {
  const extent = maxExtent(pos)
  if (!(extent > 0) || !(depth > 0)) return 0
  const leaf = extent / Math.pow(2, depth)
  return leaf * Math.max(1, leafCellsPerPoint)
}

// Voxel-subsample the Poisson input: collapse points sharing a `cell`-sized world cell
// into one averaged position + renormalised averaged normal (matches the fusion merge),
// and record how many raw points each sample stands for — its **support weight**, which
// the crate's trim and floater filter read (a 30-point surface voxel and a 1-point stray
// voxel must not look alike after thinning). Colour is dropped: mesh vertex colour is
// transferred from the FULL dense cloud afterwards. Positions come out relative to
// `origin` (Float32 — an imported cloud's absolute projected coordinates would lose
// decimetres in f32), accumulated in doubles. Returns { pos, nrm, wgt } (Float32Array).
// `cell <= 0` keeps every point (wgt all 1), still re-expressed relative to `origin`.
export function subsampleForMesh(pos, nrm, cell, origin = [0, 0, 0]) {
  const n = pos.length / 3
  const [ox, oy, oz] = origin
  if (!(cell > 0)) {
    const rel = localArray(Float32Array, n * 3)
    for (let i = 0; i < n; i++) {
      rel[i * 3] = pos[i * 3] - ox
      rel[i * 3 + 1] = pos[i * 3 + 1] - oy
      rel[i * 3 + 2] = pos[i * 3 + 2] - oz
    }
    return { pos: rel, nrm, wgt: new Float32Array(n).fill(1) }
  }
  const inv = 1 / cell
  // Numeric packed cell keys, as in the fusion accumulator — this runs over the whole
  // dense cloud (millions of points), where a template-string key allocates a string
  // per point.
  const pack = packingFor(pos, cell)
  const { bx, by, bz } = pack
  const cells = new Map()
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2]
    const dix = Math.floor(x * inv) - bx
    const diy = Math.floor(y * inv) - by
    const diz = Math.floor(z * inv) - bz
    const key = cellKey(pack, dix, diy, diz)
    let a = cells.get(key)
    if (!a) {
      a = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, n: 0 }
      cells.set(key, a)
    }
    a.x += x - ox
    a.y += y - oy
    a.z += z - oz
    a.nx += nrm[i * 3]
    a.ny += nrm[i * 3 + 1]
    a.nz += nrm[i * 3 + 2]
    a.n++
  }
  const m = cells.size
  const outPos = new Float32Array(m * 3)
  const outNrm = new Float32Array(m * 3)
  const wgt = new Float32Array(m)
  let j = 0
  for (const a of cells.values()) {
    const k = 1 / a.n
    outPos[j * 3] = a.x * k
    outPos[j * 3 + 1] = a.y * k
    outPos[j * 3 + 2] = a.z * k
    const mag = Math.hypot(a.nx, a.ny, a.nz)
    if (mag > 1e-9) {
      outNrm[j * 3] = a.nx / mag
      outNrm[j * 3 + 1] = a.ny / mag
      outNrm[j * 3 + 2] = a.nz / mag
    } else {
      outNrm[j * 3 + 2] = 1
    }
    wgt[j] = a.n
    j++
  }
  return { pos: outPos, nrm: outNrm, wgt }
}

// The box the solve spans: the per-axis `[lo, hi]` quantile range of a strided position
// sample, grown on every side by `margin` × the box's LARGEST side (a thin axis — a near-
// planar scene's z — must not get a margin of its own thinness, or its legitimate noise
// would fall outside). Returns { min:[3], max:[3] }.
export function robustBox(pos, { quantiles = [0.01, 0.99], margin = 0.25, sampleMax = 200000 } = {}) {
  const n = pos.length / 3
  const stride = Math.max(1, Math.ceil(n / sampleMax))
  const m = Math.ceil(n / stride)
  const lo = [0, 0, 0],
    hi = [0, 0, 0]
  const axis = new Float64Array(m)
  for (let d = 0; d < 3; d++) {
    let c = 0
    for (let i = 0; i < n; i += stride) axis[c++] = pos[i * 3 + d]
    const s = axis.subarray(0, c).sort()
    lo[d] = s[Math.min(c - 1, Math.floor(quantiles[0] * (c - 1)))]
    hi[d] = s[Math.min(c - 1, Math.ceil(quantiles[1] * (c - 1)))]
  }
  const grow = margin * Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  return { min: lo.map((v) => v - grow), max: hi.map((v) => v + grow) }
}

// Median nearest-neighbour distance over a strided sample of ≤ `sampleMax` points — the
// input spacing, for a cloud that has no fusion merge cell (an imported cloud). A chained
// voxel hash at a trial cell; the cell doubles until most samples find a neighbour within
// their 27-cell neighbourhood. Zero-distance duplicates are skipped. 0 for < 2 points.
export function estimatePointSpacing(pos, sampleMax = 20000) {
  const n = pos.length / 3
  if (n < 2) return 0
  let minx = Infinity,
    miny = Infinity,
    minz = Infinity,
    maxx = -Infinity,
    maxy = -Infinity,
    maxz = -Infinity
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2]
    if (x < minx) minx = x
    if (x > maxx) maxx = x
    if (y < miny) miny = y
    if (y > maxy) maxy = y
    if (z < minz) minz = z
    if (z > maxz) maxz = z
  }
  // Surface assumption: N points over the two largest extents' area.
  const ext = [maxx - minx, maxy - miny, maxz - minz].sort((a, b) => b - a)
  let cell = Math.sqrt(Math.max(ext[0] * ext[1], ext[0] * ext[0] * 1e-12) / n)
  if (!(cell > 0)) return 0
  const stride = Math.max(1, Math.floor(n / sampleMax))
  for (let attempt = 0; attempt < 8; attempt++, cell *= 2) {
    const pack = packingFor(pos, cell)
    const inv = 1 / cell
    // Up to one cell per point: typed, since an imported cloud can pass a Map's 2^24.
    const head = pack.packed ? createCellIndex(Math.min(n, 1 << 22)) : mapIndex()
    const next = localArray(Int32Array, n)
    const keyOf = (i) =>
      cellKey(
        pack,
        Math.floor(pos[i * 3] * inv) - pack.bx,
        Math.floor(pos[i * 3 + 1] * inv) - pack.by,
        Math.floor(pos[i * 3 + 2] * inv) - pack.bz,
      )
    for (let i = 0; i < n; i++) {
      const k = keyOf(i)
      next[i] = head.get(k, -1)
      head.set(k, i)
    }
    const found = []
    let sampled = 0
    for (let i = 0; i < n; i += stride) {
      sampled++
      const cx = Math.floor(pos[i * 3] * inv) - pack.bx
      const cy = Math.floor(pos[i * 3 + 1] * inv) - pack.by
      const cz = Math.floor(pos[i * 3 + 2] * inv) - pack.bz
      let best = Infinity
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const ix = cx + dx,
              iy = cy + dy,
              iz = cz + dz
            if (ix < 0 || iy < 0 || iz < 0 || ix >= pack.nx || iy >= pack.ny || iz >= pack.nz) continue
            for (let j = head.get(cellKey(pack, ix, iy, iz), -1); j >= 0; j = next[j]) {
              if (j === i) continue
              const ex = pos[j * 3] - pos[i * 3],
                ey = pos[j * 3 + 1] - pos[i * 3 + 1],
                ez = pos[j * 3 + 2] - pos[i * 3 + 2]
              const d2 = ex * ex + ey * ey + ez * ez
              if (d2 > 0 && d2 < best) best = d2
            }
          }
      // Only a neighbour within one cell is guaranteed to be the true nearest.
      if (best <= cell * cell) found.push(Math.sqrt(best))
    }
    if (found.length >= 0.8 * sampled) {
      found.sort((a, b) => a - b)
      return found[found.length >> 1]
    }
  }
  return cell
}

// The octree depth actually solved: the requested one, lowered when its leaves would be
// finer than `minLeafSpacings` input spacings (they resolve nothing and each extra level
// costs ~4× the solve), never below `minDepth` (or the request, if that is lower).
// Returns { depth, needed } — `needed` is the depth the spacing supports.
export function resolveMeshDepth(requested, extent, spacing, { minLeafSpacings = 1, minDepth = 5 } = {}) {
  const req = requested >>> 0
  if (!(extent > 0) || !(spacing > 0)) return { depth: req, needed: req }
  const needed = Math.max(1, Math.ceil(Math.log2(extent / (minLeafSpacings * spacing))))
  return { depth: Math.max(Math.min(req, needed), Math.min(req, minDepth)), needed }
}

// The crate's cleanup statistics (`MeshStats::to_vec` order) as named fields; null in,
// null out.
export function parseMeshStats(v) {
  if (!v || v.length < 11) return null
  return {
    extractedTris: v[0],
    distanceRemovedTris: v[1],
    densityRemovedTris: v[2],
    holesFilled: v[3],
    holeTris: v[4],
    components: v[5],
    componentsDropped: v[6],
    componentDroppedTris: v[7],
    keptTris: v[8],
    medianSupport: v[9],
    leafWidth: v[10],
  }
}

// The triangles a depth-`depth` solve makes from a cloud of `count` points at input
// spacing `spacing` over the longest extent `extent`. A fused cloud holds about one point
// per merge cell of surface, so the surface covers ≈ count·spacing², and the solve one
// leaf of it (extent / 2^depth) per sample; MESH_TUNING.trianglesPerLeaf of them each.
// Never more leaves than points. 0 when an input is unknown.
export function predictMeshTriangles(depth, { count, spacing, extent }, perLeaf = MESH_TUNING.trianglesPerLeaf) {
  if (!(count > 0) || !(spacing > 0) || !(extent > 0)) return 0
  const leaf = extent / 2 ** depth
  return Math.round(perLeaf * Math.min(count, count * (spacing / leaf) ** 2))
}

// Octree depth Auto (MESH_DEFAULTS.depth 0): the depth whose leaves are nearest
// `leafSpacings` input spacings (in octaves), then lowered while the mesh it predicts
// passes `maxTriangles`, within MESH_TUNING.autoDepthRange. So a small block keeps the
// detail its cloud carries and a large one stops at a mesh the browser holds.
// → { depth, leaf, triangles, limit: 'spacing' | 'triangles' | 'range' | 'unknown' }
export function autoMeshDepth(
  { count, spacing, extent },
  { leafSpacings = MESH_DEFAULTS.leafSpacings, maxTriangles = MESH_DEFAULTS.maxTriangles } = {},
) {
  const [lo, hi] = MESH_TUNING.autoDepthRange
  if (!(count > 0) || !(spacing > 0) || !(extent > 0) || !(leafSpacings > 0)) {
    return { depth: MESH_TUNING.autoDepthFallback, leaf: 0, triangles: 0, limit: 'unknown' }
  }
  const at = (d) => predictMeshTriangles(d, { count, spacing, extent })
  const want = Math.round(Math.log2(extent / (leafSpacings * spacing)))
  let depth = Math.min(hi, Math.max(lo, want))
  let limit = depth === want ? 'spacing' : 'range'
  while (depth > lo && maxTriangles > 0 && at(depth) > maxTriangles) {
    depth--
    limit = 'triangles'
  }
  return { depth, leaf: extent / 2 ** depth, triangles: at(depth), limit }
}

// autoMeshDepth's inputs as prepareMesh will see them, for the dialog: `sample` is a
// strided sample of the points the run meshes (Region applied) standing for `count`
// points. Like the run it keeps what lies inside robustBox, and takes the longest extent
// of that. → { count, spacing, extent } (extent 0 for an empty sample)
export function meshDepthBasis(sample, { count, spacing = 0 } = {}) {
  const n = Math.floor(sample.length / 3)
  if (!n || !(count > 0)) return { count: 0, spacing, extent: 0 }
  const box = robustBox(sample, {
    quantiles: MESH_TUNING.robustQuantiles,
    margin: MESH_TUNING.robustMargin,
    sampleMax: MESH_TUNING.robustSampleMax,
  })
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  let kept = 0
  for (let i = 0; i < n; i++) {
    let inside = true
    for (let d = 0; d < 3; d++) {
      const v = sample[i * 3 + d]
      if (!(v >= box.min[d] && v <= box.max[d])) inside = false
    }
    if (!inside) continue
    kept++
    for (let d = 0; d < 3; d++) {
      const v = sample[i * 3 + d]
      if (v < lo[d]) lo[d] = v
      if (v > hi[d]) hi[d] = v
    }
  }
  const extent = kept ? Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 0
  return { count: Math.round((count * kept) / n), spacing, extent }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const fmt = (v) => (Math.abs(v) >= 1e-2 && Math.abs(v) < 1e4 ? v.toFixed(3) : v.toExponential(2))

// The Poisson solver's peak heap (crates/mesh) for a solve over `nodes` octree cells of the
// finest layer (meshTiles.js nodesPerSample × the samples): a matrix row, a hash entry and a
// box each, more with the 8-byte indices of the 64-bit build (`wide`). Samples alone do not
// tell: a clean sphere takes 10 KB of heap a sample, a noisy one 4.5. Measured in Chromium
// on spheres, clean and up to 3 leaves noisy, and a terrain, 0.4 to 1.7 M cells at depths 7
// to 9: 2,000 to 2,630 bytes a cell on the 32-bit build, 3,050 to 3,360 on the 64-bit one.
// It decides which build runs (workers/ops/mesh.js) and when a solve is tiled; the 32-bit
// one running out still falls back to the 64-bit one.
const POISSON_BASE_BYTES = 64 * 2 ** 20
const POISSON_BYTES_PER_NODE = 2600
const POISSON_BYTES_PER_NODE_WIDE = 3400
export const poissonHeapBytes = (nodes, wide = false) =>
  POISSON_BASE_BYTES + (wide ? POISSON_BYTES_PER_NODE_WIDE : POISSON_BYTES_PER_NODE) * nodes

// The solve in tiles (meshTiles.js), in three steps so the tiles can run on several
// workers (workers/ops/mesh.js meshPrepare / meshTile / meshFinish): tileShare (what a tile
// worker needs: the samples, the grid and the plan, the solve's arguments and the scene's
// median support), solveMeshTile (one tile on the scene's grid, floaters kept — a piece a
// border cuts is none — cut to its core), stitchMeshTiles (the tiles welded along their
// seams and the small pieces dropped over the whole). The result is the mesh in
// parseMeshBuffer's shape plus summed stats and { count, seamEdges, openSeamEdges,
// medianSupport } as `summary`.
export function tileShare(ctx, onLog = () => {}) {
  const { sub, grid, tiling, solveArgs, nodeShare } = ctx
  onLog(
    `Mesh: one solve over ${(sub.pos.length / 3).toLocaleString('en')} samples would need ≈ ` +
      `${(ctx.heapBytes / 2 ** 30).toFixed(1)} GB — solving in ` +
      `${tiling.tiles.length} tiles (up to ${Math.max(...tiling.tiles.map((t) => t.samples)).toLocaleString('en')} ` +
      `samples each, ${tiling.overlap} leaves of overlap, along ${'xyz'[tiling.axes[0]]}/${'xyz'[tiling.axes[1]]})`,
    'info',
    'Products',
  )
  // Every tile trims against the whole scene's median support, as one solve would.
  const medianSupport =
    solveArgs.densityRatio > 0 ? supportMedian(sub.pos, sub.wgt, grid.leaf * 2 ** TRIM_DENSITY_BACKOFF) : 0
  return { sub, grid, tiling, solveArgs, medianSupport, nodeShare }
}

// Tile `i` of `share` as a task a worker solves on its own: the tile's samples (its core
// and overlap, plain arrays to hand over) and the share without the whole sample set. A
// share posted with every tile was the run's samples copied once per tile (quarry at
// depth 11: 48 copies of 175 MB), garbage that piled up in workers busy in wasm.
export function tileTask(share, i) {
  const { sub, grid, tiling, solveArgs, medianSupport } = share
  return { index: i, input: tileInput(sub, tiling, tiling.tiles[i], grid), grid, tiling, solveArgs, medianSupport }
}

// A tile task solved: { part: its cut mesh, stats: the solver's stats }.
export function solveTileTask(task, poissonFn) {
  const { index: i, input, grid, tiling, solveArgs, medianSupport } = task
  const tile = tiling.tiles[i]
  const out = poissonFn({
    ...input,
    ...solveArgs,
    minComponentShare: 0,
    medianSupport,
    grid: [...grid.origin, grid.leaf],
    tile: { index: i, count: tiling.tiles.length },
  })
  return { part: cutToCore(parseMeshBuffer(out?.bytes ?? out), tiling, tile, grid), stats: parseMeshStats(out?.stats) }
}

// Tile `i` of `share`: { part: its cut mesh, stats: the solver's stats }.
export function solveMeshTile(share, i, poissonFn) {
  return solveTileTask(tileTask(share, i), poissonFn)
}

// The tiles' results, in tile order, joined into one mesh.
export function stitchMeshTiles(share, results, onLog = () => {}) {
  const { sub, grid, tiling, solveArgs, medianSupport } = share
  const nT = tiling.tiles.length
  const sum = { extractedTris: 0, distanceRemovedTris: 0, densityRemovedTris: 0, holesFilled: 0, holeTris: 0 }
  for (const { stats: st } of results) if (st) for (const k of Object.keys(sum)) sum[k] += st[k]
  const stitched = stitchTiles(
    results.map((r) => r.part),
    tiling,
    grid,
  )
  // Two leaves, as the crate: a sample on the surface is within a leaf of a vertex.
  const minShare = solveArgs.minComponentShare
  const pieces =
    minShare > 0
      ? dropSmallPieces(stitched.pos, stitched.idx, minShare, {
          samples: sub.pos,
          weights: sub.wgt,
          reach: 2 * grid.leaf,
        })
      : null
  const pos = pieces ? pieces.pos : stitched.pos
  const idx = pieces ? pieces.idx : stitched.idx
  const openShare = stitched.seamEdges ? stitched.openSeamEdges / stitched.seamEdges : 0
  onLog(
    `Mesh: ${nT} tiles stitched — ${stitched.openSeamEdges.toLocaleString('en')} of ` +
      `${stitched.seamEdges.toLocaleString('en')} seam edges open (${(100 * openShare).toFixed(2)} %: the surface's own ` +
      'borders where they cross a seam, and where two tiles end a trimmed area differently)' +
      (medianSupport ? `; trimmed against the scene's median support ${fmt(medianSupport)}` : ''),
    'info',
    'Products',
  )
  const stats = {
    ...sum,
    components: pieces?.pieces ?? 0,
    componentsDropped: pieces?.dropped ?? 0,
    componentDroppedTris: pieces?.droppedTris ?? 0,
    keptTris: idx.length / 3,
    medianSupport,
    leafWidth: grid.leaf,
  }
  return {
    nVerts: pos.length / 3,
    nTris: idx.length / 3,
    pos,
    idx,
    stats,
    summary: { count: nT, seamEdges: stitched.seamEdges, openSeamEdges: stitched.openSeamEdges, medianSupport },
  }
}

// All tiles in this worker, one after another.
function solveTiled(ctx, poissonFn, onLog) {
  const share = tileShare(ctx, onLog)
  const results = share.tiling.tiles.map((_, i) => solveMeshTile(share, i, poissonFn))
  return stitchMeshTiles(share, results, onLog)
}

// Generate a triangle mesh from a flat dense cloud via screened Poisson. `poissonFn` is
// the injected solver: `poissonFn({ pos, nrm, wgt, depth, screening, trimDist,
// densityRatio, holeAreaRatio, minComponentShare }) → { bytes, stats }` (the worker wires
// the staged wasm `PoissonMesher`; tests pass a stub). `dense` is { count, pos (Float32 or
// Float64, 3N), col?, nrm (3N) }. `settings.mergeCell` is the fusion merge cell — the
// cloud's sample spacing — when the cloud has one; otherwise it is estimated.
//
// Input conditioning, in order, each step logged with its inputs:
//   1. spacing (merge cell, or the median nearest-neighbour distance);
//   2. robust extent — stragglers far outside the object leave the solve, so they can't
//      coarsen every octree leaf;
//   3. depth — the requested depth, lowered when its leaves would be finer than the
//      spacing (a wasted ~4× per level);
//   4. stray-point pre-filter at two leaves (each lone stray costs ~125 octree nodes);
//   5. voxel subsample to ~one sample per leaf, carrying each sample's support count,
//      relative to a local origin (an imported cloud's projected coordinates would lose
//      decimetres in f32).
// The solve then trims unsupported surface, refills small holes and drops floating
// pieces (crates/mesh `MeshOptions`). Returns { nVerts, count /* triangles */, pos, idx,
// col, summary } — `pos` keeps the source's precision (Float64 in ⇒ Float64 out) and
// `summary` is the run record persisted with the mesh. Errors loudly if nrm is missing.
export function generateMesh(dense, poissonFn, settings = {}, onLog = () => {}) {
  const ctx = prepareMesh(dense, settings, onLog)
  const tSolve = now()
  const solved = ctx.tiling ? solveTiled(ctx, poissonFn, onLog) : solveWhole(ctx, poissonFn)
  return completeMesh(dense, ctx, solved, now() - tSolve, onLog)
}

// generateMesh's input conditioning (steps 1–5 above) and its plan: the solve's arguments,
// the scene's leaf grid and, when one solve would not fit, the tiles. Returns the context
// solveWhole / tileShare and completeMesh read.
export function prepareMesh(dense, settings = {}, onLog = () => {}) {
  if (!dense || !dense.pos || !(dense.count > 0)) throw new Error('generateMesh: empty dense cloud')
  if (!dense.nrm || dense.nrm.length < dense.count * 3) {
    throw new Error('generateMesh: dense cloud has no per-point normals — build it again or estimate its normals')
  }
  const cfg = { ...MESH_DEFAULTS, ...MESH_TUNING, ...settings }
  const t0 = now()
  const n0 = dense.count

  // 1. Spacing.
  let spacing = settings.mergeCell > 0 ? settings.mergeCell : 0
  let spacingSource = 'merge cell'
  if (!spacing) {
    spacing = estimatePointSpacing(dense.pos, cfg.spacingSampleMax)
    spacingSource = 'estimated'
    onLog(
      `Mesh: input spacing ${fmt(spacing)} — median nearest-neighbour distance over ≤ ` +
        `${cfg.spacingSampleMax.toLocaleString('en')} points (this cloud has no fusion merge cell)`,
      'info',
      'Products',
    )
  }
  if (!(spacing > 0)) {
    spacing = 1
    spacingSource = 'fallback'
    onLog('Mesh: could not estimate the input spacing — using 1 world unit', 'warn', 'Products')
  }

  // 2. Robust extent.
  const box = robustBox(dense.pos, {
    quantiles: cfg.robustQuantiles,
    margin: cfg.robustMargin,
    sampleMax: cfg.robustSampleMax,
  })
  let src = { count: n0, pos: dense.pos, nrm: dense.nrm }
  {
    const keep = new Uint8Array(n0)
    let kept = 0
    for (let i = 0; i < n0; i++) {
      const x = dense.pos[i * 3],
        y = dense.pos[i * 3 + 1],
        z = dense.pos[i * 3 + 2]
      if (
        x >= box.min[0] &&
        x <= box.max[0] &&
        y >= box.min[1] &&
        y <= box.max[1] &&
        z >= box.min[2] &&
        z <= box.max[2]
      ) {
        keep[i] = 1
        kept++
      }
    }
    if (kept < n0) {
      // Local arrays (core/bigArray.js): a cloud past 178 M points makes these over 2 GiB.
      const pos = localArray(dense.pos.constructor, kept * 3)
      const nrm = localArray(Float32Array, kept * 3)
      for (let i = 0, o = 0; i < n0; i++) {
        if (!keep[i]) continue
        for (let d = 0; d < 3; d++) {
          pos[o * 3 + d] = dense.pos[i * 3 + d]
          nrm[o * 3 + d] = dense.nrm[i * 3 + d]
        }
        o++
      }
      src = { count: kept, pos, nrm }
      onLog(
        `Mesh: left ${(n0 - kept).toLocaleString('en')} far stragglers out of the solve — outside the ` +
          `${cfg.robustQuantiles.map((q) => `${q * 100}`).join('–')} % box grown by ${cfg.robustMargin * 100} %`,
        'info',
        'Products',
      )
    }
  }
  const extent = maxExtent(src.pos)

  // 3. Depth: Auto from the cloud (autoMeshDepth), or the one set.
  const fixed = cfg.depth > 0 ? cfg.depth >>> 0 : 0
  const auto = fixed ? null : autoMeshDepth({ count: src.count, spacing, extent }, cfg)
  const requested = fixed || auto.depth
  const { depth, needed } = resolveMeshDepth(requested, extent, spacing, cfg)
  if (auto) {
    const why =
      auto.limit === 'triangles'
        ? `held to ≤ ${Math.round(cfg.maxTriangles).toLocaleString('en')} triangles`
        : auto.limit === 'unknown'
          ? 'the spacing or extent is unknown'
          : auto.limit === 'range'
            ? `within depths ${MESH_TUNING.autoDepthRange.join('–')}`
            : `leaves of about ${cfg.leafSpacings} point spacings`
    onLog(
      `Mesh: Auto octree depth ${auto.depth} — leaves ${fmt(auto.leaf)} (${(auto.leaf / spacing).toFixed(1)} ` +
        `point spacings), ≈ ${auto.triangles.toLocaleString('en')} triangles; ${why}`,
      'info',
      'Products',
    )
  }
  if (depth < requested) {
    onLog(
      `Mesh: octree depth ${requested} → ${depth} — leaves at depth ${requested} would be finer than the ` +
        `input spacing (${fmt(extent)} extent / ${fmt(spacing)} spacing supports depth ${needed})`,
      'info',
      'Products',
    )
  }
  const predicted = predictMeshTriangles(depth, { count: src.count, spacing, extent })
  if (fixed && predicted > MESH_TUNING.warnTriangles) {
    onLog(
      `Mesh: depth ${depth} makes ≈ ${predicted.toLocaleString('en')} triangles from this cloud — more than a ` +
        `browser tab holds comfortably; the run may stop out of memory`,
      'warn',
      'Products',
    )
  }
  const leaf = extent > 0 ? extent / Math.pow(2, depth) : 0

  // 4. Stray-point pre-filter.
  if (cfg.isolatedCellLeaves > 0 && leaf > 0 && src.count > 0) {
    const before = src.count
    const f = removeIsolated(src, { cell: leaf * cfg.isolatedCellLeaves })
    if (f.count < before && f.count > 0) {
      src = { count: f.count, pos: f.pos, nrm: f.nrm }
      onLog(
        `Mesh: removed ${(before - f.count).toLocaleString('en')} isolated points before the solve ` +
          `(cells of ${cfg.isolatedCellLeaves} leaves, ${fmt(leaf * cfg.isolatedCellLeaves)})`,
        'info',
        'Products',
      )
    }
  }

  // 5. Subsample with support weights, relative to a local origin.
  const origin = [0, 0, 0]
  {
    const mn = [Infinity, Infinity, Infinity],
      mx = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < src.count; i++) {
      for (let d = 0; d < 3; d++) {
        const v = src.pos[i * 3 + d]
        if (v < mn[d]) mn[d] = v
        if (v > mx[d]) mx[d] = v
      }
    }
    for (let d = 0; d < 3; d++) origin[d] = (mn[d] + mx[d]) / 2
  }
  const inCell = meshInputCell(src.pos, depth, cfg.inputLeafCellsPerPoint)
  const thin = inCell > spacing * 1.01
  const sub = subsampleForMesh(src.pos, src.nrm, thin ? inCell : 0, origin)
  const inCount = sub.pos.length / 3
  if (thin && inCount < src.count) {
    onLog(
      `Mesh: subsampled input ${src.count.toLocaleString('en')} → ${inCount.toLocaleString('en')} points ` +
        `(≈1 per leaf cell, ${fmt(inCell)}; each carries its point count as support) — colour still from the ` +
        'full cloud',
      'info',
      'Products',
    )
  }

  // Cleanup parameters. The distance trim's proximity set IS the subsampled input, so its
  // radius scales with that input's spacing, not the dense GSD.
  const sampleCell = thin ? Math.max(spacing, inCell) : spacing
  const densityRatio = cfg.trimRatio?.[cfg.trim] ?? 0
  const holeAreaRatio = cfg.fillHoles && densityRatio > 0 ? cfg.holeAreaRatio : 0
  const minComponentShare = cfg.removeFloaters ? Math.max(0, cfg.minPiecePct) / 100 : 0
  const trimDist = cfg.distanceTrim > 0 ? cfg.distanceTrim * sampleCell : 0
  onLog(
    `Mesh: Poisson over ${inCount.toLocaleString('en')} points — depth ${depth} (leaf ${fmt(leaf)}), ` +
      `screening ${cfg.screening}; trim ${cfg.trim}${densityRatio ? ` (support < ${densityRatio} × median)` : ''}, ` +
      `fill holes ${holeAreaRatio ? `≤ ${holeAreaRatio * 100} % of the surrounding piece` : 'off'}, ` +
      `floaters ${minComponentShare ? `< ${cfg.minPiecePct} % of the main support` : 'kept'}` +
      (trimDist ? `, distance trim ${fmt(trimDist)}` : ''),
    'info',
    'Products',
  )

  const solveArgs = { depth, screening: cfg.screening, trimDist, densityRatio, holeAreaRatio, minComponentShare }
  const grid = poissonGrid(sub.pos, depth)
  // One solve runs on the 64-bit build where it has more than a 32-bit heap to itself; the
  // tiles are planned for the 32-bit one, which is faster.
  const nodeShare = nodesPerSample(sub.pos, grid)
  const heapBytes = poissonHeapBytes(nodeShare * inCount, cfg.oneSolveBytes > 2 ** 32)
  const tiling =
    cfg.tiles === 'off' || heapBytes <= cfg.oneSolveBytes
      ? null
      : planMeshTiles(sub.pos, grid, {
          heapFor: (samples) => poissonHeapBytes(nodeShare * samples),
          oneSolveBytes: 0, // it does not fit
          heapTarget: cfg.tileHeapBytes,
          overlapCells: cfg.tileOverlapCells,
        })
  return {
    cfg,
    t0,
    n0,
    spacing,
    spacingSource,
    requestedDepth: fixed || 'auto',
    depth,
    leaf,
    origin,
    sub,
    inCount,
    densityRatio,
    holeAreaRatio,
    minComponentShare,
    trimDist,
    solveArgs,
    grid,
    nodeShare,
    heapBytes,
    tiling,
  }
}

// One solve over all of prepareMesh's samples.
function solveWhole(ctx, poissonFn) {
  const { sub, solveArgs } = ctx
  const out = poissonFn({ pos: sub.pos, nrm: sub.nrm, wgt: sub.wgt, ...solveArgs })
  return { ...parseMeshBuffer(out?.bytes ?? out), stats: parseMeshStats(out?.stats) }
}

// The solved surface ({ nVerts, nTris, pos, idx, stats, summary? }, relative to the
// input's origin) back in the source frame, coloured, with its run record: the end of
// generateMesh, wherever the solve ran.
export function completeMesh(dense, ctx, solved, solveMs, onLog = () => {}) {
  const { cfg, t0, n0, spacing, spacingSource, depth, leaf, origin, inCount } = ctx
  const { densityRatio, holeAreaRatio, minComponentShare, trimDist } = ctx
  const tilesSummary = solved.summary ?? null
  const { nVerts, nTris, pos: rel, idx, stats } = solved
  onLog(
    `Mesh: the solve made ${nVerts.toLocaleString('en')} vertices / ${nTris.toLocaleString('en')} triangles in ` +
      `${(solveMs / 1000).toFixed(1)}s`,
    nVerts > 0 ? 'info' : 'warn',
    'Products',
  )
  if (stats) {
    onLog(
      `Mesh: cleanup — extracted ${stats.extractedTris.toLocaleString('en')} tris; trimmed ` +
        `${stats.densityRemovedTris.toLocaleString('en')} unsupported` +
        (stats.distanceRemovedTris ? ` + ${stats.distanceRemovedTris.toLocaleString('en')} far` : '') +
        `; refilled ${pluralize(stats.holesFilled, 'hole')} (${stats.holeTris.toLocaleString('en')} tris); dropped ` +
        `${stats.componentsDropped} of ${pluralize(stats.components, 'piece')} (${stats.componentDroppedTris.toLocaleString('en')} tris)`,
      'info',
      'Products',
    )
  }

  const summary = {
    sourceCount: n0,
    inputCount: inCount,
    spacing,
    spacingSource,
    requestedDepth: ctx.requestedDepth,
    depth,
    leaf,
    screening: cfg.screening,
    trim: cfg.trim,
    densityRatio,
    holeAreaRatio,
    minComponentShare,
    trimDist,
    stats,
    ...(tilesSummary ? { tiles: tilesSummary } : {}),
    solveMs: Math.round(solveMs),
    totalMs: 0,
  }
  if (nVerts === 0 || nTris === 0) {
    summary.totalMs = Math.round(now() - t0)
    return { nVerts: 0, count: 0, pos: new Float32Array(0), idx: new Uint32Array(0), col: null, summary }
  }

  // Back to the source frame, at the source's precision.
  const pos = new (dense.pos instanceof Float64Array ? Float64Array : Float32Array)(nVerts * 3)
  for (let v = 0; v < nVerts; v++) {
    pos[v * 3] = rel[v * 3] + origin[0]
    pos[v * 3 + 1] = rel[v * 3 + 1] + origin[1]
    pos[v * 3 + 2] = rel[v * 3 + 2] + origin[2]
  }

  let col = null
  if (cfg.colorize && dense.col) {
    // Nearest dense point within ±1 merge cell first; a vertex further out (a refilled
    // hole, a smoothed crease) retries on a leaf-sized grid before falling back to gray.
    const fine = transferVertexColors(pos, dense, spacing, cfg)
    col = fine.col
    let misses = fine.misses
    if (misses && leaf > spacing) {
      const coarse = transferVertexColors(pos, dense, leaf, cfg)
      misses = 0
      for (let v = 0; v < nVerts; v++) {
        if (!fine.missed[v]) continue
        if (coarse.missed[v]) {
          misses++
          continue
        }
        col[v * 3] = coarse.col[v * 3]
        col[v * 3 + 1] = coarse.col[v * 3 + 1]
        col[v * 3 + 2] = coarse.col[v * 3 + 2]
      }
    }
    onLog(
      `Mesh: coloured ${(nVerts - misses).toLocaleString('en')}/${nVerts.toLocaleString('en')} vertices from the dense cloud` +
        (misses ? ` (${misses.toLocaleString('en')} gray fallback — no dense point nearby)` : ''),
      misses ? 'debug' : 'info',
      'Products',
    )
  }

  summary.totalMs = Math.round(now() - t0)
  return { nVerts, count: nTris, pos, idx, col, summary }
}
