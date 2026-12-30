// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Pure (de)serialization of dense Stage A depth maps ↔ flat binary sidecars.
//
// A depth map is the most expensive artifact the pipeline produces (minutes per
// image on CPU), so unlike the other recomputable caches it is persisted. The
// heavy part is four per-pixel planes; everything else (dims, K, R, t) is a few
// bytes of metadata. This module is the pure half — it knows the on-disk layout
// but nothing about OPFS or the store; `utils/opfs.js` does the I/O and
// `useReconstructionStore` decides when.
//
// Layout, per map, mirroring the reconstruction cloud sidecars:
//   meta    → an entry in depthmaps/index.json
//   depth   Float32  W·H     metres along the camera ray; <= 0 means "no data", < 0 masked
//   cost    Float32  W·H     ZNCC matching cost (fusion's maxCost gate reads it)
//   nrm     Int16    2·W·H   camera-frame unit plane normals, octahedral (octNormals.js;
//                            meta normalsOct). Maps saved before hold Float32 3·W·H here;
//                            both read, told apart by length. Absent on runs that
//                            produced none — do NOT heal.
//   rgb     Uint8    3·W·H   working-resolution colour (ortho reads it)

import { isSharedArray, viewAs } from '../bigArray.js'
import { isOct } from './octNormals.js'

export const DEPTH_BIN_KEYS = ['depth', 'cost', 'nrm', 'rgb']

// Hand back a typed array's bytes as a standalone ArrayBuffer. Planes arriving
// from the worker own their buffers, but a view onto a larger buffer would
// otherwise silently persist its neighbours' bytes too.
// A plane to write: its ArrayBuffer, or a copy of its part of one; a plane in shared
// memory (a run with wasm planes, core/bigArray.js) as the view itself, which the file
// writer takes in chunks (its buffer is the whole shared group, and a slice would copy it).
function bufferOf(ta) {
  if (!ta) return null
  if (isSharedArray(ta)) return ta
  return ta.byteOffset === 0 && ta.byteLength === ta.buffer.byteLength
    ? ta.buffer
    : ta.buffer.slice(ta.byteOffset, ta.byteOffset + ta.byteLength)
}

// Coverage summary of a depth plane, computed once at write time (when the plane is
// already in hand) so the Quality Report ▸ Coverage view can read it from the tiny
// index without hydrating hundreds of MB of planes. validPx = count of depth > 0;
// depthMin/Max span the valid depths (null when none); depthMedian is the median
// valid depth (v3, PLAN-eval-quality-hub WS2.4 — the real representative depth for a
// true GSD, replacing the midpoint approximation). Collecting the valid depths to
// sort is a one-time cost at write, dwarfed by the minutes already spent computing
// the map.
// The median is selected, not sorted: a copy of every valid depth to sort was 8 B a
// pixel, past one browser buffer for a map over ~270 Mpx (and on the page's main
// thread, where saved maps are written). A positive float orders as its bits do, so
// two histograms of 2^16 bins (the high half of the bits, then the low half within the
// median's bin) give the exact (n >> 1)-th smallest depth in three passes.
export function depthCoverage(depth) {
  if (!depth || !depth.length) return { validPx: 0, depthMin: null, depthMax: null, depthMedian: null }
  let min = Infinity,
    max = -Infinity,
    n = 0
  const bits = depth instanceof Float32Array ? new Uint32Array(depth.buffer, depth.byteOffset, depth.length) : null
  const hi = new Uint32Array(65536)
  for (let i = 0; i < depth.length; i++) {
    const d = depth[i]
    if (d > 0) {
      n++
      if (d < min) min = d
      if (d > max) max = d
      if (bits) hi[bits[i] >>> 16]++
    }
  }
  if (!n) return { validPx: 0, depthMin: null, depthMax: null, depthMedian: null }
  return {
    validPx: n,
    depthMin: min,
    depthMax: max,
    depthMedian: bits ? medianOfBits(depth, bits, hi, n) : sortedMedian(depth, n),
  }
}

function medianOfBits(depth, bits, hi, n) {
  let k = n >> 1,
    top = 0
  while (k >= hi[top]) k -= hi[top++]
  const lo = new Uint32Array(65536)
  for (let i = 0; i < depth.length; i++) if (depth[i] > 0 && bits[i] >>> 16 === top) lo[bits[i] & 0xffff]++
  let low = 0
  while (k >= lo[low]) k -= lo[low++]
  return new Float32Array(new Uint32Array([((top << 16) | low) >>> 0]).buffer)[0]
}

// Any other array (a Float64 plane in a test): its valid depths sorted.
function sortedMedian(depth, n) {
  const vals = new Float64Array(n)
  let j = 0
  for (let i = 0; i < depth.length; i++) if (depth[i] > 0) vals[j++] = depth[i]
  return vals.sort()[n >> 1]
}

// Split one in-memory depth map into { meta, buffers } for the writer. The
// display PNG (`displayBlob`) is deliberately dropped: the images store
// already persists it per image, and it is display-only.
export function serializeDepthMap(m) {
  const cov = depthCoverage(m.depth)
  return {
    meta: {
      uuid: m.uuid,
      width: m.width,
      height: m.height,
      K: { fx: m.K.fx, fy: m.K.fy, cx: m.K.cx, cy: m.K.cy },
      R: m.R.map((row) => [...row]),
      t: [...m.t],
      ...(m.sources ? { sources: [...m.sources] } : {}),
      hasNormals: !!m.normals,
      ...(m.normals && isOct(m.normals) ? { normalsOct: true } : {}),
      validPx: cov.validPx,
      depthMin: cov.depthMin,
      depthMax: cov.depthMax,
      depthMedian: cov.depthMedian,
    },
    buffers: {
      depth: bufferOf(m.depth),
      cost: bufferOf(m.cost),
      nrm: bufferOf(m.normals),
      rgb: bufferOf(m.rgb),
    },
  }
}

// Expected byte length of each plane at these dimensions: `nrm` the octahedral normals
// maps are written with, `nrmF32` the Float32 ones of maps saved before.
export function planeBytes(width, height) {
  const px = width * height
  return { depth: px * 4, cost: px * 4, nrm: px * 4, nrmF32: px * 3 * 4, rgb: px * 3 }
}

// Rebuild one depth map from its metadata + sidecar buffers. Returns null when a
// required plane is missing or the wrong size for the recorded dimensions —
// a truncated write / half-deleted project must surface as "recompute the depth
// maps", never as planes that fuse into a silently wrong dense cloud.
export function deserializeDepthMap(meta, buffers) {
  if (!meta || !buffers) return null
  const { width, height } = meta
  if (!(width > 0) || !(height > 0)) return null
  const want = planeBytes(width, height)
  for (const key of ['depth', 'cost', 'rgb']) {
    if (!buffers[key] || buffers[key].byteLength !== want[key]) return null
  }
  // Normals are optional, but a present-and-wrong-sized one is still corruption.
  const hasNrm = !!buffers.nrm && buffers.nrm.byteLength > 0
  const nrmOct = hasNrm && buffers.nrm.byteLength === want.nrm
  if (hasNrm && !nrmOct && buffers.nrm.byteLength !== want.nrmF32) return null
  return {
    uuid: meta.uuid,
    width,
    height,
    K: meta.K,
    R: meta.R,
    t: meta.t,
    // An ArrayBuffer, or a view (a plane read into WebAssembly memory: depthFileReader.js).
    depth: viewAs(Float32Array, buffers.depth),
    cost: viewAs(Float32Array, buffers.cost),
    rgb: viewAs(Uint8Array, buffers.rgb),
    normals: hasNrm ? (nrmOct ? viewAs(Int16Array, buffers.nrm) : viewAs(Float32Array, buffers.nrm)) : null,
  }
}

// Depth maps live in the main sparse cloud's coordinate frame, so a re-run of the
// sparse reconstruction invalidates them. The cloud id is NOT enough on its own:
// `upsertSparseCloud` carries the previous id forward on a rebuild. Its
// `createdAt` is refreshed by every upsert, so id+createdAt is the fingerprint.
// version 2 added validPx/depthMin/depthMax to each map's meta; version 3 adds
// depthMedian (the real GSD basis). A v1/v2 index simply lacks the newer fields —
// the coverage view falls back (midpoint for GSD, "—" for the rest) rather than
// refusing or re-hydrating; a missing field must never trip the staleness path
// (isDepthIndexStale is about the sparse-cloud stamp only).
export function buildDepthIndex(maps, { sparseCloud, settings } = {}) {
  return {
    version: 3,
    sparseCloudId: sparseCloud?.id ?? null,
    sparseCreatedAt: sparseCloud?.createdAt ?? null,
    settings: settings ?? null,
    maps: maps.map((m) => serializeDepthMap(m).meta),
  }
}

// True when persisted maps cannot be trusted against the current sparse cloud.
// A missing stamp (hand-edited / future legacy index) counts as stale: refusing
// costs a recompute, accepting risks a wrong cloud.
export function isDepthIndexStale(index, sparseCloud) {
  if (!index || !Array.isArray(index.maps) || !index.maps.length) return false
  if (!sparseCloud) return true
  if (index.sparseCloudId == null || index.sparseCreatedAt == null) return true
  return index.sparseCloudId !== sparseCloud.id || index.sparseCreatedAt !== sparseCloud.createdAt
}

// Total bytes of the per-pixel planes across maps — for the "persisted N MB" log
// line, computed from metadata alone so a restore can report before loading.
export function depthMapBytes(metas) {
  let total = 0
  for (const m of metas) {
    const want = planeBytes(m.width, m.height)
    total += want.depth + want.cost + want.rgb + (m.hasNormals ? (m.normalsOct ? want.nrm : want.nrmF32) : 0)
  }
  return total
}
