// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Points out of an octree into memory (dev/planning/plan-lod.md ▸ L5): what a tool
// that needs resident points reads from a streamed cloud. Pure over a reader
// (core/lod/reader.js).
//
// The octree's levels are even subsamples (every level halves the spacing), so a
// budget is met by stopping at a level: every node inside the box down to that level,
// which is the whole cloud thinned evenly, never a cut-off part of it. A tool that
// needs no more than a given spacing (a DEM of a given cell size) stops there too.

import { MAX_FLOAT64_XYZ_POINTS, POS_CHUNK_POINTS } from '../bufferLimit.js'
import { nodeCube } from './octree.js'
import { sharedArray } from '../bigArray.js'

const intersects = (cube, box) =>
  [0, 1, 2].every(
    (k) => cube.min[k] <= (box.max[k] ?? Infinity) && cube.min[k] + cube.size >= (box.min[k] ?? -Infinity),
  )

/**
 * Which nodes to read. box { min: [x,y,z], max } (null sides unbounded) in the
 * cloud's coordinates; maxPoints: the budget (the root level is always read);
 * minSpacing: no level finer than this is needed; chunked: the caller takes the
 * positions in chunks (extractPoints), so one buffer's wall does not cap the read.
 * → { nodes, level, deepest, estimate (points in the chosen nodes, before the box and
 * class filters), spacing, complete (every level read) }
 */
export function planExtract(nodes, lod, { box = null, maxPoints = Infinity, minSpacing = 0, chunked = false } = {}) {
  // An unchunked read lands in one Float64 xyz buffer: never plan past the browser's
  // buffer wall (core/bufferLimit.js), whatever budget the caller derived maxPoints from.
  if (!chunked) maxPoints = Math.min(maxPoints, MAX_FLOAT64_XYZ_POINTS)
  const hits = [],
    perLevel = []
  for (const n of nodes.values()) {
    if (box && !intersects(nodeCube(lod.root, n.key), box)) continue
    hits.push(n)
    perLevel[n.key[0]] = (perLevel[n.key[0]] ?? 0) + n.count
  }
  const deepest = perLevel.length - 1
  let level = 0,
    estimate = perLevel[0] ?? 0
  for (let l = 1; l <= deepest; l++) {
    if (lod.spacing / 2 ** (l - 1) <= minSpacing) break // the level above is fine enough
    const next = estimate + (perLevel[l] ?? 0)
    if (next > maxPoints) break
    estimate = next
    level = l
  }
  return {
    nodes: hits.filter((n) => n.key[0] <= level),
    level,
    deepest,
    estimate,
    spacing: lod.spacing / 2 ** level,
    complete: level >= deepest,
  }
}

/**
 * Read the planned nodes into one flat cloud { count, pos: Float64Array, col?,
 * attributes }. `box` filters points (the nodes only bound it); `classes` (a Set of
 * LAS classes) keeps those; `fields: 'xyz'` reads positions only. `chunked`: `pos` is
 * an array of `chunkPoints`-point chunks (core/bufferLimit.js posChunks), written as
 * the nodes are read, so a read past one buffer's wall holds no second copy. `shared`
 * (with `chunked`): the chunks in shared memory (core/bigArray.js), for a caller that
 * hands them to several workers.
 */
export async function extractPoints(
  reader,
  plan,
  lod,
  {
    box = null,
    classes = null,
    fields = 'all',
    chunked = false,
    shared = false,
    chunkPoints = POS_CHUNK_POINTS,
    onProgress,
  } = {},
) {
  const newChunk = (n) => (shared ? sharedArray(Float64Array, n, { minBytes: 0 }) : new Float64Array(n))
  const lo = [0, 1, 2].map((k) => box?.min?.[k] ?? -Infinity),
    hi = [0, 1, 2].map((k) => box?.max?.[k] ?? Infinity)
  const wantCol = fields !== 'xyz' && lod.layout.colour
  const attrs = fields === 'xyz' ? [] : lod.layout.attributes
  const parts = []
  const chunks = [] // chunked: the positions, filled in node order
  let cur = null, // the chunk being filled, and its next free point
    curN = 0
  const putChunked = (src, keep, n) => {
    for (let k = 0; k < n; k++) {
      if (!cur || curN === chunkPoints) {
        if (cur) chunks.push(cur)
        cur = newChunk(3 * chunkPoints)
        curN = 0
      }
      const i = keep[k]
      cur[3 * curN] = src[3 * i]
      cur[3 * curN + 1] = src[3 * i + 1]
      cur[3 * curN + 2] = src[3 * i + 2]
      curN++
    }
  }
  let total = 0,
    read = 0
  for (const node of plan.nodes) {
    const pts = await reader.read(node, { as: 'absolute' })
    read += node.count
    const cls = classes ? pts.attributes.classification : null
    const keep = new Uint32Array(pts.count)
    let n = 0
    for (let i = 0; i < pts.count; i++) {
      const x = pts.pos[3 * i],
        y = pts.pos[3 * i + 1],
        z = pts.pos[3 * i + 2]
      if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) continue
      if (cls && !classes.has(cls[i])) continue
      keep[n++] = i
    }
    // Only the kept points are held past this node: a box read near the point budget
    // otherwise held every node's full decode (positions and all attributes) until the
    // end, about twice the data.
    if (n) {
      if (chunked) putChunked(pts.pos, keep, n)
      if (!chunked || wantCol || attrs.length)
        parts.push(compactNode(pts, keep.subarray(0, n), { wantCol, attrs, xyz: !chunked }))
      total += n
    }
    onProgress?.(read, plan.estimate)
  }
  // The last chunk cut to its points (a copy of at most one chunk).
  if (cur) {
    if (curN === chunkPoints) chunks.push(cur)
    else {
      const last = newChunk(3 * curN)
      last.set(cur.subarray(0, 3 * curN))
      chunks.push(last)
    }
  }
  const pos = chunked ? chunks : new Float64Array(3 * total)
  const col = wantCol ? new Uint8Array(3 * total) : null
  const T = {
    uint8: Uint8Array,
    int8: Int8Array,
    uint16: Uint16Array,
    int16: Int16Array,
    uint32: Uint32Array,
    int32: Int32Array,
    float32: Float32Array,
    float64: Float64Array,
  }
  const attributes = Object.fromEntries(attrs.map((a) => [a.name, new T[a.type](total)]))
  let o = 0
  for (const part of parts) {
    if (!chunked) pos.set(part.pos, 3 * o)
    if (col) col.set(part.col, 3 * o)
    for (const a of attrs) attributes[a.name].set(part.attributes[a.name], o)
    o += part.count
  }
  return { count: total, pos, ...(col ? { col } : {}), attributes }
}

// A node's kept points as arrays of their own, so the full decode can be collected.
// `xyz: false` leaves the positions out (a chunked read has written them already).
function compactNode(pts, keep, { wantCol, attrs, xyz = true }) {
  const n = keep.length
  const pos = new Float64Array(xyz ? 3 * n : 0)
  const col = wantCol ? new Uint8Array(3 * n) : null
  const attributes = Object.fromEntries(attrs.map((a) => [a.name, new pts.attributes[a.name].constructor(n)]))
  for (let k = 0; k < n; k++) {
    const i = keep[k]
    if (xyz) {
      pos[3 * k] = pts.pos[3 * i]
      pos[3 * k + 1] = pts.pos[3 * i + 1]
      pos[3 * k + 2] = pts.pos[3 * i + 2]
    }
    if (col) {
      col[3 * k] = pts.col[3 * i]
      col[3 * k + 1] = pts.col[3 * i + 1]
      col[3 * k + 2] = pts.col[3 * i + 2]
    }
    for (const a of attrs) attributes[a.name][k] = pts.attributes[a.name][i]
  }
  return { count: n, pos, col, attributes }
}
