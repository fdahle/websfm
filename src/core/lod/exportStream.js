// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A streamed cloud written out node by node (dev/planning/plan-lod.md ▸ L5): the
// octree is read one node at a time, so the file is never in memory whole. Pure over
// a reader (core/lod/reader.js); yields parts for a Blob, the header last for LAS
// (its per-return counts are known only at the end), so the caller puts it first.
//
// LAS and LAZ keep the octree's quantisation (an imported LAS's own scale and offset:
// the coordinates come back exactly) and the source file's projection VLRs. PLY, XYZ
// and E57 are written as the in-memory exporters write them. Points come in octree order,
// not the source file's.
//
// With `sim` (a georeference) every point is placed by it as it is written, and the file
// gets its own quantisation and the project's CRS: so a dense cloud too large to copy into
// one buffer for the in-memory exporter is written from its octree.
//
// With `filter` ({ excludeClasses, region }, core/products/exportFilter.js) each node
// keeps only the points the Points filters keep, tested in the octree's own coordinates
// (before `sim`); `tally` ({ read, byClass, byRegion }) counts what was left out. Every
// format's count is then known only at the end: LAS and LAZ write their header last,
// PLY's header and E57's first part are handed back by the writer for the caller to
// put first.

import { applySimilarity } from '../products/georef.js'
import { geoKeysForEpsg } from '../products/geotiff.js'
import {
  encodeLasPoints,
  encodeLas14Points,
  writeLasHeader,
  writeLas14Header,
  wktBytes,
  extraBytesVlr,
  LAS_RECORD_F2,
  LAS_RECORD_F3,
  NATIVE_FIELDS,
  gpsTimeIsStandard,
} from '../io/las.js'
import { LASZIP_VLR_USER_ID, LASZIP_VLR_RECORD_ID } from '../io/laz.js'
import { copcPlanFor, lodWkt } from './copcWrite.js'
import { cloudToPlyParts, FLOAT32_EXACT_ABS } from '../products/exporters.js'
import { cloudToXyzParts } from '../io/cloudText.js'
import { createE57Writer } from '../io/e57.js'
import { keptPoints, newTally } from '../products/exportFilter.js'

// The standard LAS fields a streamed cloud's attributes go in, by the in-memory writer's
// table (io/las.js NATIVE_FIELDS), judged on the octree's value ranges; a cloud whose
// values fall outside one (a class over 31) writes it as extra bytes. A GPS time makes
// the file point format 3, as the in-memory writer makes it.
const EXTRA_TYPE = { uint8: 1, int8: 2, uint16: 3, int16: 4, uint32: 5, int32: 6, float32: 9, float64: 10 }
const EXTRA_SIZE = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 9: 4, 10: 8 }

const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/**
 * The LAS record plan from the octree's attribute layout and value ranges, for LAS
 * and LAZ alike (the codec carries extra bytes as a LASzip BYTE item). An attribute
 * with no extra-bytes type is listed as `dropped`.
 */
export function lasPlanFor(lod) {
  const native = [],
    extra = [],
    dropped = []
  let offset = 0
  for (const a of lod.layout.attributes) {
    const r = lod.stats?.ranges?.[a.name],
      range = NATIVE_FIELDS[a.name]
    const fits =
      r &&
      (range === null
        ? Number.isFinite(r.min) && Number.isFinite(r.max)
        : range && Number.isInteger(r.min) && Number.isInteger(r.max) && r.min >= range[0] && r.max <= range[1])
    if (fits) {
      native.push(a.name)
      continue
    }
    const dataType = EXTRA_TYPE[a.type]
    if (!dataType) {
      dropped.push(a.name)
      continue
    }
    extra.push({ name: a.name, source: a.name, dataType, size: EXTRA_SIZE[dataType], offset })
    offset += EXTRA_SIZE[dataType]
  }
  const format = native.includes('gpsTime') ? 3 : 2
  return { format, recordLength: (format === 3 ? LAS_RECORD_F3 : LAS_RECORD_F2) + offset, native, extra, dropped }
}

export { newTally }

// Whether the cloud's GPS times are standard (adjusted) GPS time, from its range.
const gpsStandardOf = (lod) => {
  const r = lod.stats?.ranges?.gpsTime
  return r ? gpsTimeIsStandard(null, [r.min, r.max]) : false
}

// The nodes' points in absolute coordinates, each cut to what `filter` keeps.
async function* nodes(reader, filter = null, tally = newTally()) {
  for (const node of reader.nodes.values()) {
    if (!node.count) continue
    const pts = keptPoints(await reader.read(node, { as: 'absolute' }), filter, tally)
    if (pts) yield pts
  }
}

/**
 * LAS: → { header: Uint8Array, parts: async iterator of Uint8Array }; the header is
 * filled in once `parts` is exhausted (call `header()` then).
 */
export function lodToLas(
  reader,
  lod,
  {
    onProgress,
    compressor = null,
    sim = null,
    crsCode = null,
    geographic = false,
    vertical = null,
    las14 = false,
    wkt = null,
    filter = null,
    tally = newTally(),
  } = {},
) {
  // LAS 1.4 (point format 6/7, its CRS in WKT): the plan COPC writes by, else 2/3.
  const plan = las14
    ? copcPlanFor(lod.layout.attributes ?? [], lod.stats?.ranges ?? {}, !!lod.layout.colour)
    : lasPlanFor(lod)
  const placed = sim ? placedFrame(lod.bounds, sim) : null
  const { scale, offset } = placed ?? lod.layout
  const byReturn = [0, 0, 0, 0, 0]
  let written = 0
  // The written points' own box, for the header when placed or filtered (the octree box is larger).
  const seen = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }
  async function* parts() {
    for await (const raw of nodes(reader, filter, tally)) {
      const pts = sim ? { ...raw, pos: placePositions(raw.pos, raw.count, sim, seen) } : raw
      if (!sim && filter) grow(seen, raw.pos, raw.count)
      const native = Object.fromEntries(plan.native.map((n) => [n, pts.attributes[n]]))
      const rn = pts.attributes.returnNumber
      for (let i = 0; i < pts.count; i++) {
        const k = (rn ? rn[i] : 1) - 1
        if (k >= 0 && k < 5) byReturn[k]++
      }
      const records = (las14 ? encodeLas14Points : encodeLasPoints)({
        n: pts.count,
        getX: (i) => pts.pos[3 * i],
        getY: (i) => pts.pos[3 * i + 1],
        getZ: (i) => pts.pos[3 * i + 2],
        getC: pts.col ? (i) => [pts.col[3 * i], pts.col[3 * i + 1], pts.col[3 * i + 2]] : () => null,
        scale,
        offset,
        format: plan.format,
        recordLength: plan.recordLength,
        native,
        extra: plan.extra.map((e) => ({ ...e, values: pts.attributes[e.source] })),
      })
      if (compressor) {
        // The codec takes at most 8 MB per push; its output is handed over as it grows.
        const step = Math.floor((8 << 20) / plan.recordLength) * plan.recordLength
        for (let o = 0; o < records.length; o += step) compressor.push(records.subarray(o, o + step))
        const out = compressor.drain()
        if (out.length) yield out
      } else yield records
      written += pts.count
      onProgress?.(tally.read, lod.points)
    }
  }
  function header(lazVlr = null) {
    // Placed by a georeference: the project's CRS, not the source file's projection.
    // LAS 1.4 names its CRS in WKT only: the project's when placed, else the source's.
    const sourceWkt = las14 && !sim ? lodWkt(lod) : null
    const vlrs = las14
      ? (sim ? wkt : sourceWkt)
        ? [{ userId: 'LASF_Projection', recordId: 2112, description: 'OGC WKT', data: wktBytes(sim ? wkt : sourceWkt) }]
        : []
      : sim
        ? crsCode
          ? [geoKeyVlr(crsCode, geographic, vertical)]
          : []
        : (lod.file?.projection ?? []).map((v) => ({ ...v, data: fromBase64(v.data) }))
    if (plan.extra.length) vlrs.push(extraBytesVlr(plan.extra))
    if (lazVlr)
      vlrs.push({ userId: LASZIP_VLR_USER_ID, recordId: LASZIP_VLR_RECORD_ID, description: 'lazcodec', data: lazVlr })
    const box =
      (placed || filter) && written
        ? {
            minX: seen.lo[0],
            minY: seen.lo[1],
            minZ: seen.lo[2],
            maxX: seen.hi[0],
            maxY: seen.hi[1],
            maxZ: seen.hi[2],
          }
        : placed?.bbox
    const { minX, minY, minZ, maxX, maxY, maxZ } = box ?? {
      minX: lod.bounds.min[0],
      minY: lod.bounds.min[1],
      minZ: lod.bounds.min[2],
      maxX: lod.bounds.max[0],
      maxY: lod.bounds.max[1],
      maxZ: lod.bounds.max[2],
    }
    return (las14 ? writeLas14Header : writeLasHeader)({
      n: written,
      vlrs,
      scale,
      offset,
      bbox: { minX, minY, minZ, maxX, maxY, maxZ },
      compressed: !!lazVlr,
      format: plan.format,
      recordLength: plan.recordLength,
      // The range is { min, max }; gpsTimeIsStandard reads [min, max].
      gpsStandard: gpsStandardOf(lod),
      pointsByReturn: lod.layout.attributes.some((a) => a.name === 'returnNumber') ? byReturn : null,
    })
  }
  // LAZ, once `parts` is exhausted: the header, then the stream's first 8 bytes (the
  // chunk-table offset, made absolute), then the parts, then `tail`.
  function lazEnds() {
    const { vlr, data } = compressor.finish()
    const head = header(vlr)
    const first = data.slice(0, 8)
    const dv = new DataView(first.buffer)
    dv.setBigInt64(0, dv.getBigInt64(0, true) + BigInt(head.length), true)
    return { header: head, first, tail: data.subarray(8) }
  }
  return { parts: parts(), header, lazEnds, dropped: plan.dropped, written: () => written }
}

// A node's positions placed by the georeference, in doubles (CRS-sized coordinates);
// `seen` grows to their box.
function placePositions(pos, n, sim, seen) {
  const out = new Float64Array(3 * n)
  for (let i = 0; i < n; i++) {
    const q = applySimilarity(sim, [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]])
    for (let k = 0; k < 3; k++) {
      out[3 * i + k] = q[k]
      if (q[k] < seen.lo[k]) seen.lo[k] = q[k]
      if (q[k] > seen.hi[k]) seen.hi[k] = q[k]
    }
  }
  return out
}

// `seen` grown to the box of `n` positions.
function grow(seen, pos, n) {
  for (let i = 0; i < 3 * n; i++) {
    const k = i % 3
    if (pos[i] < seen.lo[k]) seen.lo[k] = pos[i]
    if (pos[i] > seen.hi[k]) seen.hi[k] = pos[i]
  }
}

// The placed cloud's box (the octree box's corners placed: it holds every point) and a
// quantisation for it, by the in-memory LAZ writer's rule: the span over 2³¹, at least
// 0.1 mm in CRS units.
export function placedFrame(bounds, sim) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  for (let c = 0; c < 8; c++) {
    const corner = [0, 1, 2].map((k) => ((c >> k) & 1 ? bounds.max[k] : bounds.min[k]))
    const q = applySimilarity(sim, corner)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], q[k])
      hi[k] = Math.max(hi[k], q[k])
    }
  }
  const scaleFor = (span) => Math.max((span / 2 ** 31) * 1.01, 1e-4)
  return {
    scale: [0, 1, 2].map((k) => scaleFor(hi[k] - lo[k])),
    offset: lo,
    bbox: { minX: lo[0], minY: lo[1], minZ: lo[2], maxX: hi[0], maxY: hi[1], maxZ: hi[2] },
  }
}

// The GeoKeyDirectory VLR (LASF_Projection 34735) for an EPSG code, as io/las.js writes it.
function geoKeyVlr(code, geographic, vertical = null) {
  const keys = geoKeysForEpsg(code, geographic, vertical)
  const dir = [1, 1, 0, keys.length]
  for (const k of keys) dir.push(k[0], k[1], k[2], k[3])
  const body = new Uint8Array(dir.length * 2)
  const bv = new DataView(body.buffer)
  dir.forEach((v, i) => bv.setUint16(i * 2, v, true))
  return { userId: 'LASF_Projection', recordId: 34735, description: 'GeoKeyDirectory', data: body }
}

/**
 * PLY (binary or 'ply-ascii') or XYZ: → { parts: async iterator of parts (strings or
 * Uint8Arrays), header(), written() }. Once `parts` is exhausted, `header()` gives PLY's
 * header with the count written (null for XYZ), for the caller to put first.
 */
export function lodToText(reader, lod, { format, color = true, onProgress, filter = null, tally = newTally() } = {}) {
  let written = 0,
    head = null
  // One position type for the whole file (each node is written by its own call):
  // doubles when the cloud's bounds hold CRS-sized coordinates.
  const b = lod.bounds
  const positions =
    b && Math.max(...b.min.map(Math.abs), ...b.max.map(Math.abs)) >= FLOAT32_EXACT_ABS ? 'double' : 'float'
  async function* parts() {
    for await (const pts of nodes(reader, filter, tally)) {
      const cloud = { count: pts.count, pos: pts.pos, ...(pts.col ? { col: pts.col } : {}), attributes: pts.attributes }
      if (format === 'xyz') {
        yield* cloudToXyzParts(cloud, { color })
      } else if (format === 'ply-ascii') {
        // Each node's header is cut off its first part; the first node's is kept.
        let headless = false
        for (const part of cloudToPlyParts(cloud, { binary: false, color })) {
          if (headless) {
            yield part
            continue
          }
          const end = part.indexOf('end_header\n') + 'end_header\n'.length
          head ??= part.slice(0, end)
          yield part.slice(end)
          headless = true
        }
      } else {
        const it = cloudToPlyParts(cloud, { binary: true, color, positions })
        const nodeHead = it.next().value
        head ??= new TextDecoder().decode(nodeHead)
        for (let p = it.next(); !p.done; p = it.next()) yield p.value
      }
      written += pts.count
      onProgress?.(tally.read, lod.points)
    }
  }
  function header() {
    if (format === 'xyz') return null
    if (head == null) throw new Error('no point to write')
    const text = head.replace(/element vertex \d+/, `element vertex ${written}`)
    return format === 'ply-ascii' ? text : new TextEncoder().encode(text)
  }
  return { parts: parts(), header, written: () => written }
}

/**
 * E57, its points placed by `sim` when given: → { parts, ends(), written() }; once
 * `parts` is exhausted, `ends()` gives { head, tail }: the file is head, parts, tail.
 */
export function lodToE57(
  reader,
  lod,
  { color = true, name, crsWkt = null, sim = null, filter = null, tally = newTally(), onProgress } = {},
) {
  const rgb = !!(color && lod.layout.colour)
  const writer = createE57Writer({ rgb, name, crsWkt })
  const seen = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }
  let written = 0
  async function* parts() {
    for await (const raw of nodes(reader, filter, tally)) {
      const pos = sim ? placePositions(raw.pos, raw.count, sim, seen) : raw.pos
      const out = writer.push(
        raw.count,
        (i) => pos[3 * i],
        (i) => pos[3 * i + 1],
        (i) => pos[3 * i + 2],
        rgb ? raw.col : null,
      )
      for (const p of out) yield p
      written += raw.count
      onProgress?.(tally.read, lod.points)
    }
  }
  function ends() {
    const { head, parts: tail } = writer.finish()
    return { head, tail }
  }
  return { parts: parts(), ends, written: () => written }
}
