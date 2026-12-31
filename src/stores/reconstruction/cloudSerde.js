// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { markRaw } from 'vue'
import { packAttributes, unpackAttributes, attributeLayout } from '../../core/io/cloudAttributes.js'
import { makePackedPoints } from '../../core/sfm/resultCodec.js'
import { pairCheckToBuffer, pairCheckFromBuffer } from '../../core/sfm/pairAgreement.js'
import { isSharedArray, viewAs } from '../../core/bigArray.js'

// Cloud ↔ on-disk shape. Lifted out of useReconstructionStore so the format has one
// home and can be round-tripped in tests (it handles three cloud kinds and a CSR
// view-track layout).
//
// Lives under stores/ rather than core/ because it applies `markRaw`: the big typed
// arrays and the points array must stay PLAIN, both because a reactive Proxy is
// wasteful over millions of points and because it cannot be structured-cloned to a
// worker. core/ may not import Vue, so this is store-layer by construction.
//
// `makeCloudId` is injected rather than imported: cloud ids are minted by the store
// (a monotonic per-session counter); a restore only falls back to one for a
// document cloud that carries no id.

// Pack one cloud into the on-disk shape: small metadata (cameras stay JSON —
// ~hundreds at most) plus binary buffers for the heavy per-point data. Colour is
// whole-cloud (the colouring pass runs over every point), so a single hasColor
// flag governs the col buffer. View-tracks use a CSR layout: vcount[i] tracks for
// point i, flattened into vcam/vkp; camera uuids are dictionary-encoded via
// viewUuids (seeded from the cloud's cameras, extended for any stray uuid).
// Dense clouds are already flat ({ count, pos:Float32, col:Uint8 }) with no
// view-tracks, so serialization is near-passthrough. pos keeps its in-memory width
// on disk: a computed Float32 cloud writes 12 bytes per point, an imported Float64
// one 24. The file is self-describing by its size (posArray below), so a cloud
// whose older Float64 file is reused (savedCloudFiles.js) still reads correctly.
// Earlier saves widened every dense/mesh pos to Float64: twice the bytes to read,
// plus a full widening copy on every save and a narrowing copy on every load — at
// 20 M points that was 494 MB read and two transient copies per open.
// `{ buffers: false }` returns the same metadata with `buffers: null` and allocates
// nothing — the save path for a cloud whose sidecars are reused (savedCloudFiles.js).
// `shared`: the arrays that are in another cloud's sidecars already, left out the same way.
export function serializeDenseCloud(c, { buffers = true, shared = null } = {}) {
  const N = c.count || 0
  // A streamed cloud (core/lod/streamed.js): its points live only in its octree.
  if (!c.pos && c.lod) {
    return {
      id: c.id,
      name: c.name,
      kind: 'dense',
      createdAt: c.createdAt,
      streamed: true,
      posType: 'f64',
      imported: !!c.imported,
      derived: !!c.derived,
      ...(c.basedOn ? { basedOn: c.basedOn } : {}),
      ...(c.classifiedBy ? { classifiedBy: c.classifiedBy } : {}),
      ...(c.section ? { section: true } : {}),
      secondary: !!c.secondary,
      cameras: [],
      pointCount: N,
      hasColor: false,
      hasNormals: false,
      viewUuids: [],
      buffers: null,
    }
  }
  const meta = {
    id: c.id,
    name: c.name,
    kind: 'dense',
    createdAt: c.createdAt,
    posType: c.pos instanceof Float64Array ? 'f64' : 'f32',
    imported: !!c.imported,
    derived: !!c.derived,
    // What it was built from (core/products/productSet.js); absent on an import.
    ...(c.basedOn ? { basedOn: c.basedOn } : {}),
    // What Classify Points ran on it (cloudEdits.js); absent on other clouds.
    ...(c.classifiedBy ? { classifiedBy: c.classifiedBy } : {}),
    ...(c.section ? { section: true } : {}),
    secondary: !!c.secondary,
    cameras: [],
    pointCount: N,
    hasColor: !!c.col,
    hasNormals: !!c.nrm,
    viewUuids: [],
  }
  if (!buffers) return { ...meta, buffers: null }
  // World-space normals stay Float32 on disk (unit scale — no precision gain from
  // widening). Absent on normal-less/legacy runs; the reader leaves nrm undefined.
  return {
    ...meta,
    buffers: {
      pos: shared?.pos ? null : savedBuffer(c.pos, N * 3),
      col: c.col && !shared?.col ? savedBuffer(c.col, N * 3) : null,
      nrm: c.nrm && !shared?.nrm ? savedBuffer(c.nrm, N * 3) : null,
      vcount: null,
      vcam: null,
      vkp: null,
      vx: null,
      vy: null,
    },
  }
}

// The first `n` elements to save: a copy's ArrayBuffer, so the save holds data that
// later edits cannot change. A shared array (core/bigArray.js, a cloud past 2 GiB) is
// saved as a view of itself: a copy would need one buffer past the browser's limit, and
// the cloud is replaced, never edited in place, so the view stays what was saved.
const savedBuffer = (a, n) => (isSharedArray(a) ? a.subarray(0, n) : a.slice(0, n).buffer)

// Mesh cloud on-disk shape: pos (per-vertex, its in-memory width as for dense) + col
// (Uint8, per-vertex) + idx (Uint32, 3·triangles). nVerts + count(=tris) in metadata.
export function serializeMeshCloud(c, { buffers = true } = {}) {
  const nVerts = c.nVerts || 0
  const meta = {
    id: c.id,
    name: c.name,
    kind: 'mesh',
    createdAt: c.createdAt,
    posType: c.pos instanceof Float64Array ? 'f64' : 'f32',
    imported: !!c.imported,
    derived: !!c.derived,
    // What it was built from (core/products/productSet.js); absent on an import.
    ...(c.basedOn ? { basedOn: c.basedOn } : {}),
    secondary: !!c.secondary,
    cameras: [],
    pointCount: nVerts,
    nVerts,
    triCount: c.count || 0,
    hasColor: !!c.col,
    viewUuids: [],
    ...(c.meshSummary ? { meshSummary: c.meshSummary } : {}),
    // A textured mesh: UVs (Float32, 2 per vertex) and the atlas pages (JPEG bytes in
    // one buffer, each page's slice here) are sidecars; the page table and the
    // face groups per page are metadata.
    ...(c.uv && c.texture
      ? {
          hasUv: true,
          texture: { pages: c.texture.pages, groups: c.texture.groups, bytes: c.texture.data.byteLength },
          ...(c.textureSummary ? { textureSummary: c.textureSummary } : {}),
        }
      : {}),
  }
  if (!buffers) return { ...meta, buffers: null }
  const pos = c.pos.slice(0, nVerts * 3)
  const col = c.col ? c.col.slice(0, nVerts * 3) : null
  const idx = c.idx ? Uint32Array.from(c.idx) : new Uint32Array(0)
  return {
    ...meta,
    buffers: {
      pos: pos.buffer,
      col: col ? col.buffer : null,
      idx: idx.buffer,
      ...(meta.hasUv ? { uv: c.uv.slice(0, nVerts * 2).buffer, texture: c.texture.data.slice().buffer } : {}),
      vcount: null,
      vcam: null,
      vkp: null,
      vx: null,
      vy: null,
    },
  }
}

function serializeCloudData(c, opts) {
  if (c.kind === 'dense') return serializeDenseCloud(c, opts)
  if (c.kind === 'mesh') return serializeMeshCloud(c, opts)
  // A sparse cloud's points are already the columns the disk format stores
  // (SparsePoints): write them as they are (the save does not transfer them).
  const pts = c.points
  const own = (a) => (a.byteOffset !== 0 || a.byteLength !== a.buffer.byteLength ? a.slice() : a)
  const { pos, col, colorMask, viewUuids, vcount, vcam, vkp, vx, vy } = pts.columns()
  const pairCheck = c.pairCheck ? pairCheckToBuffer(c.pairCheck) : null
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    createdAt: c.createdAt,
    imported: !!c.imported,
    secondary: !!c.secondary,
    // The lens and film frame the cameras were solved in (displayFrame.js
    // calibrationSnapshot): plain data, saved in the document beside the cameras.
    ...(c.calibration ? { calibration: c.calibration } : {}),
    // The frame a DEM-held reconstruction was solved in (sparseRun.js heldFrameOf).
    ...(c.heldFrame ? { heldFrame: c.heldFrame } : {}),
    // Its pairs checked against it (core/sfm/pairAgreement.js): the header here, the
    // columns in the pairCheck file. Absent on clouds solved before the check existed.
    ...(pairCheck ? { pairCheck: pairCheck.meta } : {}),
    cameras: [...c.cameras.entries()].map(([uuid, cam]) => ({ uuid, ...cam })),
    pointCount: pts.length,
    hasColor: pts.hasColor,
    viewUuids: [...viewUuids],
    buffers: {
      pos: own(pos).buffer,
      col: col ? own(col).buffer : null,
      colorMask: col && colorMask ? own(colorMask).buffer : null,
      vcount: own(vcount).buffer,
      vcam: own(vcam).buffer,
      vkp: own(vkp).buffer,
      vx: vx ? own(vx).buffer : null,
      vy: vy ? own(vy).buffer : null,
      ...(pairCheck ? { pairCheck: pairCheck.buffer } : {}),
    },
  }
}

// A dense/mesh pos sidecar as stored: 12 bytes per point is Float32 (a view, no
// copy), 24 is Float64 — narrowed to Float32 only for an older computed cloud that
// was Float32 in memory when saved. Imported Float64 coordinates are never narrowed.
// A saved buffer is an ArrayBuffer, or past 2 GiB a shareable Uint8Array (opfs readBin):
// viewAs reads either without a copy.
function posArray(c, buffer, n) {
  if (!buffer) return new Float64Array(0)
  if (n > 0 && buffer.byteLength === n * 12) return viewAs(Float32Array, buffer)
  const stored = viewAs(Float64Array, buffer)
  return c.posType === 'f32' && !c.imported ? new Float32Array(stored) : stored
}

function deserializeCloudData(c, makeCloudId) {
  const N = c.pointCount ?? 0
  const b = c.buffers || {}
  // Dense clouds restore into the flat shape with their original position precision.
  // Retain Float64 precision in memory, including imported projected coordinates.
  if (c.kind === 'dense' && c.streamed) {
    return {
      id: c.id ?? makeCloudId(),
      name: c.name ?? 'Dense cloud',
      kind: 'dense',
      createdAt: c.createdAt ?? Date.now(),
      cameras: markRaw(new Map()),
      ...(c.imported ? { imported: true } : {}),
      ...(c.derived ? { derived: true } : {}),
      ...(Array.isArray(c.basedOn) ? { basedOn: c.basedOn } : {}),
      ...(c.classifiedBy ? { classifiedBy: c.classifiedBy } : {}),
      ...(c.section ? { section: true } : {}),
      count: N,
      pos: null,
      col: null,
    }
  }
  if (c.kind === 'dense') {
    const posF = posArray(c, b.pos, N)
    const col = c.hasColor && b.col ? viewAs(Uint8Array, b.col) : null
    // Normals stay Float32 on disk; undefined when the run produced none (no heal).
    const nrm = c.hasNormals && b.nrm ? viewAs(Float32Array, b.nrm) : null
    return {
      id: c.id ?? makeCloudId(),
      name: c.name ?? 'Dense cloud',
      kind: 'dense',
      createdAt: c.createdAt ?? Date.now(),
      cameras: markRaw(new Map()),
      ...(c.imported ? { imported: true } : {}),
      // Absent on projects saved before cloud editing existed ⇒ not derived.
      ...(c.derived ? { derived: true } : {}),
      ...(Array.isArray(c.basedOn) ? { basedOn: c.basedOn } : {}),
      ...(c.classifiedBy ? { classifiedBy: c.classifiedBy } : {}),
      ...(c.section ? { section: true } : {}),
      count: N,
      pos: markRaw(posF),
      col: col ? markRaw(col) : null,
      ...(nrm ? { nrm: markRaw(nrm) } : {}),
    }
  }
  if (c.kind === 'mesh') {
    const nVerts = c.nVerts ?? N
    const posF = posArray(c, b.pos, nVerts)
    const col = c.hasColor && b.col ? viewAs(Uint8Array, b.col) : null
    const idx = b.idx ? viewAs(Uint32Array, b.idx) : new Uint32Array(0)
    return {
      id: c.id ?? makeCloudId(),
      name: c.name ?? 'Mesh',
      kind: 'mesh',
      createdAt: c.createdAt ?? Date.now(),
      cameras: markRaw(new Map()),
      ...(c.imported ? { imported: true } : {}),
      // A Mesh ▾ tool output; a re-mesh must never replace it. Absent on meshes
      // saved before mesh editing existed ⇒ not derived.
      ...(c.derived ? { derived: true } : {}),
      ...(Array.isArray(c.basedOn) ? { basedOn: c.basedOn } : {}),
      count: c.triCount ?? idx.length / 3,
      nVerts,
      pos: markRaw(posF),
      idx: markRaw(idx),
      col: col ? markRaw(col) : null,
      // The mesh run record; absent on meshes saved before it existed ⇒ unknown.
      ...(c.meshSummary ? { meshSummary: c.meshSummary } : {}),
      ...(c.hasUv && b.uv && b.texture
        ? {
            uv: markRaw(viewAs(Float32Array, b.uv)),
            texture: markRaw({ data: viewAs(Uint8Array, b.texture), pages: c.texture.pages, groups: c.texture.groups }),
            ...(c.textureSummary ? { textureSummary: c.textureSummary } : {}),
          }
        : {}),
    }
  }
  const pos = b.pos ? new Float64Array(b.pos) : new Float64Array(0)
  const col = c.hasColor && b.col ? viewAs(Uint8Array, b.col) : null
  const colorMask = b.colorMask ? viewAs(Uint8Array, b.colorMask) : null
  const vcount = b.vcount ? viewAs(Uint32Array, b.vcount) : null
  const vcam = b.vcam ? viewAs(Uint32Array, b.vcam) : null
  const vkp = b.vkp ? viewAs(Uint32Array, b.vkp) : null
  const vx = b.vx ? viewAs(Float32Array, b.vx) : null
  const vy = b.vy ? viewAs(Float32Array, b.vy) : null
  const viewUuids = c.viewUuids || []

  const cameras = new Map()
  for (const cam of c.cameras || []) {
    // `rs`: a rolling-shutter camera's readout (core/sfm/rollingShutter.js), absent for a
    // global shutter.
    const { uuid, R, t, K, rs } = cam
    cameras.set(uuid, rs ? { R, t, K, rs } : { R, t, K })
  }

  // A cloud saved without tracks (none in practice) restores with no views.
  const points = makePackedPoints({
    pos,
    col,
    colorMask,
    viewUuids,
    vx,
    vy,
    vcount: vcount ?? new Uint32Array(N),
    vcam: vcam ?? new Uint32Array(0),
    vkp: vkp ?? new Uint32Array(0),
  })
  // An optional extra: a file that does not fit its header drops the check, never the cloud.
  const pcFile =
    b.pairCheck && ArrayBuffer.isView(b.pairCheck) ? new Uint8Array(b.pairCheck).slice().buffer : b.pairCheck
  const pairCheck = c.pairCheck ? pairCheckFromBuffer(c.pairCheck, pcFile) : null
  return {
    id: c.id ?? makeCloudId(),
    name: c.name ?? 'Sparse cloud',
    kind: c.kind ?? 'sparse',
    createdAt: c.createdAt ?? Date.now(),
    ...(c.imported ? { imported: true } : {}),
    ...(c.secondary ? { secondary: true } : {}),
    ...(c.calibration ? { calibration: markRaw(c.calibration) } : {}),
    ...(c.heldFrame ? { heldFrame: markRaw(c.heldFrame) } : {}),
    ...(pairCheck ? { pairCheck: markRaw(pairCheck) } : {}),
    cameras: markRaw(cameras),
    points: markRaw(points),
  }
}

// Keep view styling and scalar fields alongside every cloud kind.
// `reuse` ({ key: { name, bytes } }, from savedCloudFiles.js) means the cloud's heavy
// data is unchanged since a save that wrote those files: the metadata is rebuilt (it
// carries the editable name/visibility/style) but no buffer is allocated or copied,
// and the saver points this generation at the existing files. Only dense and mesh
// clouds qualify; a sparse cloud always serialises in full. `shared` (the same shape):
// some of a dense cloud's arrays are in files of another cloud, and only the rest is
// serialised.
export function serializeCloud(c, { reuse = null, shared = null } = {}) {
  const count = c.kind === 'mesh' ? c.nVerts : (c.count ?? c.points?.length ?? 0)
  const style = c.style ? JSON.parse(JSON.stringify(c.style)) : null
  if (reuse && (c.kind === 'dense' || c.kind === 'mesh')) {
    const data = serializeCloudData(c, { buffers: false })
    const { fields } = attributeLayout(c.attributes, count)
    return {
      ...data,
      visible: c.visible !== false,
      style,
      ...(c.note ? { note: c.note } : {}),
      attributeFields: fields,
      ...lodMeta(c),
      buffers: null,
      reuse,
    }
  }
  const data = serializeCloudData(c, { shared })
  const { fields, buffer } = packAttributes(c.attributes, count)
  return {
    ...data,
    visible: c.visible !== false,
    style,
    ...(c.note ? { note: c.note } : {}),
    attributeFields: fields,
    ...lodMeta(c),
    buffers: { ...data.buffers, attributes: buffer },
    ...(shared ? { reuse: shared } : {}),
  }
}

// A dense cloud's level-of-detail octree (reconstruction/cloudLod.js): metadata only,
// its files live in lod/. Restored only when it still describes the cloud's points.
const lodMeta = (c) => (c.kind === 'dense' && c.lod ? { lod: JSON.parse(JSON.stringify(c.lod)) } : {})

// The memory of a saved buffer, which starts at its first byte: opfs readBin gives a
// large file as a Uint8Array over shared memory, and `new T(view, offset, n)` would copy
// all of a view from its start, whatever the offset and the length.
const memoryOf = (b) => (ArrayBuffer.isView(b) ? (b.byteOffset ? b.slice().buffer : b.buffer) : b)

// Attributes (intensity, classification, …) are optional extras: a damaged
// attribute sidecar drops that cloud's attributes, never the cloud — and never,
// by throwing inside the restore map, every other cloud in the project. The
// reason rides along as `attributeError` (not persisted) for the restore log.
export function deserializeCloud(c, makeCloudId) {
  const cloud = deserializeCloudData(c, makeCloudId)
  let attributes = {},
    attributeError = null
  try {
    attributes = unpackAttributes(c.attributeFields, memoryOf(c.buffers?.attributes), c.pointCount ?? 0)
  } catch (err) {
    attributeError = err?.message ?? String(err)
  }
  // A streamed cloud's octree is all it has, so it is kept as it is. A resident
  // cloud's is kept only when it was built from these very points: the same
  // generation (`createdAt`, which every edit renews; reconstruction/cloudLod.js
  // stamps it) and count. An edit that keeps the count (a reclassify) must not bring
  // the old octree back.
  const lod =
    c.kind === 'dense' &&
    c.lod &&
    (c.streamed ||
      (c.lod.points === (c.pointCount ?? 0) && c.lod.cloudCreatedAt != null && c.lod.cloudCreatedAt === c.createdAt))
      ? markRaw(c.lod)
      : null
  return {
    ...cloud,
    visible: c.visible !== false,
    style: c.style ?? null,
    ...(typeof c.note === 'string' && c.note ? { note: c.note } : {}),
    ...(lod ? { lod } : {}),
    ...(Object.keys(attributes).length ? { attributes: markRaw(attributes) } : {}),
    ...(attributeError ? { attributeError } : {}),
  }
}
