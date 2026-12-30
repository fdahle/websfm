// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { localArray, viewAs } from '../bigArray.js'
import { deserializeDepthMap, planeBytes } from './depthMapCodec.js'

// A whole file's bytes. A large plane is read in pieces into one array: two workers each
// reading a plane of about 2 GB in one arrayBuffer() made the browser refuse the reads
// (NotReadableError, or a failed buffer allocation) where the same planes read one at a time.
// `local`: the planes stay in this worker (fusion, the depth filter's judging), so a large
// one goes into WebAssembly memory (core/bigArray.js localArray), outside the tab's 16 GiB of
// ArrayBuffers: a slab's reads of whole 29,900 px planes (6.6 GB a map, beside 3.5 GB of
// comparison planes) ran the pool dry while the last slab's waited for the collector.
// Such a buffer cannot be transferred: a plane that is posted is read without it.
// Returns an ArrayBuffer, or with `local` possibly a Uint8Array view: read it with viewAs.
const LIMITS = { wholeMax: 256 * 2 ** 20, chunkBytes: 64 * 2 ** 20, localMin: undefined }
let limits = LIMITS
// Tests only: smaller thresholds (null: the defaults), so small planes take the large path.
export function setReadLimits(next = null) {
  limits = next ? { ...LIMITS, ...next } : LIMITS
}
export async function readWhole(
  file,
  { chunkBytes = limits.chunkBytes, wholeMax = limits.wholeMax, local = false } = {},
) {
  if (file.size <= wholeMax) return file.arrayBuffer()
  const out = local ? localArray(Uint8Array, file.size, { minBytes: limits.localMin }) : new Uint8Array(file.size)
  for (let off = 0; off < file.size; off += chunkBytes)
    out.set(new Uint8Array(await file.slice(off, Math.min(file.size, off + chunkBytes)).arrayBuffer()), off)
  return local ? out : out.buffer
}

// File/Blob handles are structured-cloned without materializing their bytes.
// Each call owns one map; callers release it before requesting its replacement.
// `normals: false` leaves the normal plane unread (4 B/px, 12 in maps saved before): the
// orthophoto never uses it.
// `local`: see readWhole (also for the readers below).
export async function readDepthFiles(entry, { normals = true, local = false } = {}) {
  const buffers = {}
  for (const [key, file] of Object.entries(entry.files)) {
    buffers[key] = file && (normals || key !== 'nrm') ? await readWhole(file, { local }) : null
  }
  const map = deserializeDepthMap(entry, buffers)
  if (!map) throw new Error(`Corrupt depth map ${entry.uuid}; recompute depth maps`)
  return { ...map, name: entry.name }
}

// A comparison view in streamed fusion's consistency check reads only its depth
// plane and camera. Every reference map is checked against every other map, so
// the comparison reads are N² — loading the cost/rgb/normal sidecars too (23 B/px
// instead of 4) made them ~6× the I/O and allocation for data nobody reads.
export async function readDepthOnly(entry, { local = false } = {}) {
  const file = entry.files?.depth
  const buffer = file ? await readWhole(file, { local }) : null
  if (
    !buffer ||
    !(entry.width > 0) ||
    !(entry.height > 0) ||
    buffer.byteLength !== planeBytes(entry.width, entry.height).depth
  ) {
    throw new Error(`Corrupt depth map ${entry.uuid}; recompute depth maps`)
  }
  return {
    uuid: entry.uuid,
    name: entry.name,
    width: entry.width,
    height: entry.height,
    K: entry.K,
    R: entry.R,
    t: entry.t,
    depth: viewAs(Float32Array, buffer),
  }
}

// A reference map in the streamed cross-view filter needs its depth and cost — never
// its rgb or normals.
export async function readDepthAndCost(entry, { local = false } = {}) {
  const want = planeBytes(entry.width, entry.height)
  const read = async (key) => {
    const buffer = entry.files?.[key] ? await readWhole(entry.files[key], { local }) : null
    if (!buffer || buffer.byteLength !== want[key])
      throw new Error(`Corrupt depth map ${entry.uuid}; recompute depth maps`)
    return viewAs(Float32Array, buffer)
  }
  return { depth: await read('depth'), cost: await read('cost') }
}

// A map for fusion's pre-passes (core/dense/fusionPlan.js `{ light }` requests): its
// camera, depth and cost, never its rgb or normals (2/3 of its bytes).
export async function readDepthCostMap(entry, { local = false } = {}) {
  const { depth, cost } = await readDepthAndCost(entry, { local })
  return {
    uuid: entry.uuid,
    name: entry.name,
    width: entry.width,
    height: entry.height,
    K: entry.K,
    R: entry.R,
    t: entry.t,
    depth,
    cost,
  }
}

// A reference map's pixel box for one fusion slab (fusion.js, tiled streamed runs):
// `box` = [u0, u1, v0, v1] (inclusive, the slab outline's), null for none. The planes
// hold only the box, row-major, and `crop` = { u0, v0, w, h } says where they sit;
// width, height, K, R and t stay the whole map's, so every pixel keeps its own
// coordinates and a plane is read at (v − v0)·w + (u − u0). A very large map's slab
// then holds its share of the map, not all of it (a 185-MP map is 2.8 GB of planes).
export function cropMapPlanes(map, box) {
  const W = map.width
  const [u0, u1, v0, v1] = box ?? [0, -1, 0, -1]
  const w = Math.max(0, u1 - u0 + 1),
    h = Math.max(0, v1 - v0 + 1)
  const take = (plane, per) => {
    if (!plane) return null
    const out = new plane.constructor(w * h * per)
    for (let r = 0; r < h; r++)
      out.set(plane.subarray(((v0 + r) * W + u0) * per, ((v0 + r) * W + u0 + w) * per), r * w * per)
    return out
  }
  const nrmPer = map.normals ? map.normals.length / (W * map.height) : 0
  return {
    ...map,
    depth: take(map.depth, 1),
    cost: take(map.cost, 1),
    rgb: take(map.rgb, 3),
    normals: take(map.normals, nrmPer),
    crop: { u0, v0, w, h },
  }
}

// cropMapPlanes read from the map's files: each plane's rows v0…v1 in chunks of about
// `chunkBytes`, the box's columns kept, so at most one chunk beside the box is held.
export async function readDepthCrop(entry, box, { chunkBytes = 64 * 1024 * 1024, local = false } = {}) {
  const W = entry.width,
    H = entry.height
  const full = planeBytes(W, H)
  const [u0, u1, v0, v1] = box ?? [0, -1, 0, -1]
  const w = Math.max(0, u1 - u0 + 1),
    h = Math.max(0, v1 - v0 + 1)
  const corrupt = () => new Error(`Corrupt depth map ${entry.uuid}; recompute depth maps`)
  const read = async (file, bpp) => {
    const out = local ? localArray(Uint8Array, w * h * bpp, { minBytes: limits.localMin }) : new Uint8Array(w * h * bpp)
    const rowBytes = W * bpp,
      rows = Math.max(1, Math.floor(chunkBytes / rowBytes))
    for (let v = v0; v <= v1; v += rows) {
      const n = Math.min(rows, v1 - v + 1)
      const buf = new Uint8Array(await file.slice(v * rowBytes, (v + n) * rowBytes).arrayBuffer())
      for (let r = 0; r < n; r++)
        out.set(buf.subarray(r * rowBytes + u0 * bpp, r * rowBytes + (u0 + w) * bpp), (v - v0 + r) * w * bpp)
    }
    return out
  }
  const files = entry.files ?? {}
  for (const key of ['depth', 'cost', 'rgb']) if (!files[key] || files[key].size !== full[key]) throw corrupt()
  const nrm = files.nrm && files.nrm.size > 0 ? files.nrm : null
  if (nrm && nrm.size !== full.nrm && nrm.size !== full.nrmF32) throw corrupt()
  const oct = nrm && nrm.size === full.nrm
  return {
    uuid: entry.uuid,
    name: entry.name,
    width: W,
    height: H,
    K: entry.K,
    R: entry.R,
    t: entry.t,
    depth: viewAs(Float32Array, await read(files.depth, 4)),
    cost: viewAs(Float32Array, await read(files.cost, 4)),
    rgb: await read(files.rgb, 3),
    normals: nrm ? (oct ? viewAs(Int16Array, await read(nrm, 4)) : viewAs(Float32Array, await read(nrm, 12))) : null,
    crop: { u0, v0, w, h },
  }
}
