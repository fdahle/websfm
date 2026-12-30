// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// PLY point-cloud / mesh reader. Pure bytes → flat arrays; no per-point objects
// (dense-scale invariant). Handles ascii and binary_little_endian 1.0 (big-endian
// is rejected with a clear error); reads x/y/z (float or double), colors
// (red/green/blue or diffuse_red/…, uchar), normals (nx/ny/nz, float/double),
// and — when an `element face` exists — triangle indices from a
// `property list <uchar|uint8|…> <int|uint|…> vertex_indices|vertex_index`.
// Other scalar vertex properties are retained as named point attributes.
// Polygons with >3 vertices are fanned into triangles.
//
// Returns a cloud { count, pos: Float64Array(3N), col?: Uint8Array(3N),
// nrm?: Float32Array(3N) } or, with faces, a mesh { nVerts, count /* tris */,
// pos, idx: Uint32Array(3T), col? }.

import { pluralize } from '../textFormat.js'

const SCALAR_BYTES = {
  char: 1,
  uchar: 1,
  int8: 1,
  uint8: 1,
  short: 2,
  ushort: 2,
  int16: 2,
  uint16: 2,
  int: 4,
  uint: 4,
  int32: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
}

function readScalar(dv, offset, type) {
  switch (type) {
    case 'char':
    case 'int8':
      return dv.getInt8(offset)
    case 'uchar':
    case 'uint8':
      return dv.getUint8(offset)
    case 'short':
    case 'int16':
      return dv.getInt16(offset, true)
    case 'ushort':
    case 'uint16':
      return dv.getUint16(offset, true)
    case 'int':
    case 'int32':
      return dv.getInt32(offset, true)
    case 'uint':
    case 'uint32':
      return dv.getUint32(offset, true)
    case 'float':
    case 'float32':
      return dv.getFloat32(offset, true)
    case 'double':
    case 'float64':
      return dv.getFloat64(offset, true)
    default:
      throw new Error(`PLY: unknown scalar type "${type}"`)
  }
}

// Parse the header text into { format, elements: [{ name, count, props }] } where
// props is [{ name, type, listCountType?, listItemType? }].
function parseHeader(text) {
  const lines = text.split(/\r?\n/)
  let format = null
  const elements = []
  let cur = null
  for (const line of lines) {
    const tok = line.trim().split(/\s+/)
    if (tok[0] === 'format') format = tok[1]
    else if (tok[0] === 'element') {
      cur = { name: tok[1], count: Number(tok[2]), props: [] }
      elements.push(cur)
    } else if (tok[0] === 'property' && cur) {
      if (tok[1] === 'list') cur.props.push({ name: tok[4], type: 'list', listCountType: tok[2], listItemType: tok[3] })
      else cur.props.push({ name: tok[2], type: tok[1] })
    }
  }
  return { format, elements }
}

const COLOR_NAMES = { red: 0, green: 1, blue: 2, diffuse_red: 0, diffuse_green: 1, diffuse_blue: 2 }
const FACE_LIST_NAMES = new Set(['vertex_indices', 'vertex_index'])

// Header end + layout from the leading bytes (the header is ASCII and must fit
// the first 64 KiB, as it always has).
function readPlyHeader(bytes) {
  const probe = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 65536)))
  if (!/^ply\r?\n/.test(probe)) throw new Error('Not a PLY file (missing "ply" magic)')
  const endMatch = /end_header\r?\n/.exec(probe)
  if (!endMatch) throw new Error('PLY: header end not found (truncated file?)')
  const bodyOffset = endMatch.index + endMatch[0].length
  const { format, elements } = parseHeader(probe.slice(0, endMatch.index))

  if (format === 'binary_big_endian') {
    throw new Error('PLY: big-endian binary files are not supported — re-export as little-endian or ascii')
  }
  if (format !== 'ascii' && format !== 'binary_little_endian') {
    throw new Error(`PLY: unsupported format "${format}"`)
  }
  return { format, elements, bodyOffset }
}

// Vertex layout + output arrays for one parse. Triangles grow in a typed array
// (a JS number array of 30 M indices is the heap trap this format invites).
function plyState({ format, elements }) {
  const vertexEl = elements.find((e) => e.name === 'vertex')
  if (!vertexEl) throw new Error('PLY: no vertex element')
  const faceEl = elements.find((e) => e.name === 'face')

  // Column/byte layout of the vertex element.
  const layout = { x: null, y: null, z: null, col: [null, null, null], nrm: [null, null, null] }
  const scalarFields = []
  let stride = 0
  vertexEl.props.forEach((p, i) => {
    if (p.type === 'list') throw new Error(`PLY: list property "${p.name}" on the vertex element is not supported`)
    const slot = { index: i, offset: stride, type: p.type }
    if (p.name === 'x') layout.x = slot
    else if (p.name === 'y') layout.y = slot
    else if (p.name === 'z') layout.z = slot
    else if (p.name in COLOR_NAMES) layout.col[COLOR_NAMES[p.name]] = slot
    else if (p.name === 'nx') layout.nrm[0] = slot
    else if (p.name === 'ny') layout.nrm[1] = slot
    else if (p.name === 'nz') layout.nrm[2] = slot
    else scalarFields.push({ name: p.name, ...slot })
    stride +=
      SCALAR_BYTES[p.type] ??
      (() => {
        throw new Error(`PLY: unknown property type "${p.type}"`)
      })()
  })
  if (!layout.x || !layout.y || !layout.z) throw new Error('PLY: vertex element lacks x/y/z')
  const hasCol = layout.col.every((s) => s !== null)
  const hasNrm = layout.nrm.every((s) => s !== null)

  const n = vertexEl.count
  return {
    format,
    elements,
    faceEl,
    layout,
    scalarFields,
    stride,
    n,
    pos: new Float64Array(n * 3),
    col: hasCol ? new (layout.col.some((s) => WIDE_TYPES.has(s.type)) ? Uint16Array : Uint8Array)(n * 3) : null,
    nrm: hasNrm ? new Float32Array(n * 3) : null,
    attributes: Object.fromEntries(scalarFields.map((field) => [field.name, new Float64Array(n)])),
    tris: growableU32(), // flat triangle indices (fanned)
  }
}

function growableU32() {
  let buf = new Uint32Array(1024),
    len = 0
  return {
    push(v) {
      if (len === buf.length) {
        const next = new Uint32Array(buf.length * 2)
        next.set(buf)
        buf = next
      }
      buf[len++] = v
    },
    get length() {
      return len
    },
    take() {
      return buf.slice(0, len)
    },
  }
}

// Color scale: uchar is the norm; float 0–1 colors appear in the wild. 16-bit colour
// (ushort, as PDAL writes LAS colour) is read as it is into a Uint16Array and scaled
// to bytes when the file is read (colourBytes), as only then is it known whether it
// spans 0–65535 or holds 8-bit values in 16-bit fields, as LAS files may.
const FLOAT_TYPES = new Set(['float', 'double', 'float32', 'float64'])
const WIDE_TYPES = new Set(['ushort', 'uint16', 'uint', 'uint32', 'int', 'int32'])
const colByte = (v, type) =>
  WIDE_TYPES.has(type)
    ? Math.max(0, Math.min(65535, Math.round(v)))
    : Math.max(0, Math.min(255, Math.round(FLOAT_TYPES.has(type) ? v * 255 : v)))

// 16-bit colour as bytes: 0–65535 scaled (65535 → 255), or 8-bit values as they are.
function colourBytes(col) {
  if (!(col instanceof Uint16Array)) return col
  let max = 0
  for (let i = 0; i < col.length; i++) if (col[i] > max) max = col[i]
  const out = new Uint8Array(col.length)
  if (max > 255) for (let i = 0; i < col.length; i++) out[i] = Math.round(col[i] / 257)
  else out.set(col)
  return out
}

// A face element's vertex list: the list named as one (vertex_indices, vertex_index),
// wherever it stands among the element's properties (a colour or texcoord list may come
// first). Null for an element without one.
const faceListOf = (el) =>
  el.name === 'face' ? (el.props.find((p) => p.type === 'list' && FACE_LIST_NAMES.has(p.name)) ?? null) : null
const isFaceList = (el) => !!faceListOf(el)

// The ASCII body, one line at a time, walking element by element: push(text) any
// number of times (partial lines are carried), then finish().
function plyAsciiBody(st) {
  const { elements, layout, scalarFields, pos, col, nrm, attributes, tris } = st
  let ei = 0,
    ri = 0,
    carry = ''
  const advance = () => {
    while (ei < elements.length && ri >= elements[ei].count) {
      ei++
      ri = 0
    }
  }
  advance()
  function line(l) {
    if (!l.trim() || l.startsWith('comment')) return
    if (ei >= elements.length) return
    const el = elements[ei]
    if (el.name === 'vertex') {
      const i = ri
      const t = l.trim().split(/\s+/)
      pos[i * 3] = Number(t[layout.x.index])
      pos[i * 3 + 1] = Number(t[layout.y.index])
      pos[i * 3 + 2] = Number(t[layout.z.index])
      for (const field of scalarFields) attributes[field.name][i] = Number(t[field.index])
      if (col) for (let c = 0; c < 3; c++) col[i * 3 + c] = colByte(Number(t[layout.col[c].index]), layout.col[c].type)
      if (nrm) for (let c = 0; c < 3; c++) nrm[i * 3 + c] = Number(t[layout.nrm[c].index])
    } else if (isFaceList(el)) {
      // Walk the properties in order: a scalar is one token, a list its count and items.
      const t = l.trim().split(/\s+/).map(Number)
      const faceList = faceListOf(el)
      let at = 0
      for (const pr of el.props) {
        if (pr.type !== 'list') {
          at++
          continue
        }
        const k = t[at]
        if (pr === faceList)
          for (let v = 2; v < k; v++) {
            tris.push(t[at + 1])
            tris.push(t[at + v])
            tris.push(t[at + v + 1])
          }
        at += 1 + k
      }
    } // else: an element we do not read, skipped line by line
    ri++
    advance()
  }
  const strip = (l) => (l.endsWith('\r') ? l.slice(0, -1) : l)
  return {
    push(text) {
      const lines = (carry + text).split('\n')
      carry = lines.pop()
      for (const l of lines) line(strip(l))
    },
    finish() {
      line(strip(carry))
      carry = ''
      // Running out inside a vertex or face element is a truncated file; trailing
      // elements we only skip are not read anyway.
      for (let k = ei; k < elements.length; k++) {
        const el = elements[k]
        if ((el.name === 'vertex' || isFaceList(el)) && el.count > (k === ei ? ri : 0)) {
          throw new Error('PLY: ascii data truncated')
        }
      }
    },
  }
}

function plyBinaryBody(st, bytes, bodyOffset) {
  const { elements, layout, scalarFields, stride, n, pos, col, nrm, attributes, tris } = st
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let p = bodyOffset
  for (const el of elements) {
    if (el.name === 'vertex') {
      if (p + n * stride > bytes.length) throw new Error('PLY: vertex data truncated')
      for (let i = 0; i < n; i++) {
        pos[i * 3] = readScalar(dv, p + layout.x.offset, layout.x.type)
        pos[i * 3 + 1] = readScalar(dv, p + layout.y.offset, layout.y.type)
        pos[i * 3 + 2] = readScalar(dv, p + layout.z.offset, layout.z.type)
        if (col)
          for (let c = 0; c < 3; c++)
            col[i * 3 + c] = colByte(readScalar(dv, p + layout.col[c].offset, layout.col[c].type), layout.col[c].type)
        if (nrm)
          for (let c = 0; c < 3; c++) nrm[i * 3 + c] = readScalar(dv, p + layout.nrm[c].offset, layout.nrm[c].type)
        for (const field of scalarFields) attributes[field.name][i] = readScalar(dv, p + field.offset, field.type)
        p += stride
      }
    } else {
      // Walk any list-bearing element record by record (fixed stride otherwise).
      const listProp = el.props.find((pr) => pr.type === 'list')
      const faceList = faceListOf(el)
      if (!listProp) {
        p += el.count * el.props.reduce((s, pr) => s + SCALAR_BYTES[pr.type], 0)
        continue
      }
      for (let f = 0; f < el.count; f++) {
        for (const pr of el.props) {
          if (pr.type !== 'list') {
            p += SCALAR_BYTES[pr.type]
            continue
          }
          const k = readScalar(dv, p, pr.listCountType)
          p += SCALAR_BYTES[pr.listCountType]
          if (pr === faceList) {
            const idx = new Array(k)
            for (let v = 0; v < k; v++) {
              idx[v] = readScalar(dv, p, pr.listItemType)
              p += SCALAR_BYTES[pr.listItemType]
            }
            for (let v = 1; v + 1 < k; v++) {
              tris.push(idx[0])
              tris.push(idx[v])
              tris.push(idx[v + 1])
            }
          } else {
            p += k * SCALAR_BYTES[pr.listItemType]
          }
        }
      }
    }
  }
}

// Points without finite coordinates: NaN marks a missed return in the clouds PCL and
// depth cameras write. They have no place, and one would spoil the cloud's extent, so
// they are left out (as cloudText.js does), with the triangles that use them.
function withoutInvalidPoints(st) {
  const { pos, nrm, attributes, n } = st
  const col = colourBytes(st.col)
  const valid = (i) => Number.isFinite(pos[i * 3]) && Number.isFinite(pos[i * 3 + 1]) && Number.isFinite(pos[i * 3 + 2])
  let kept = 0
  for (let i = 0; i < n; i++) if (valid(i)) kept++
  const tris = st.tris.take()
  if (kept === n) return { n, pos, col, nrm, attributes, tris, dropped: 0 }
  if (!kept) throw new Error('PLY: no point has valid coordinates')
  const at = new Int32Array(n).fill(-1) // old index → new
  for (let i = 0, k = 0; i < n; i++) if (valid(i)) at[i] = k++
  const pick = (from, width) => {
    if (!from) return null
    const out = new from.constructor(kept * width)
    for (let i = 0; i < n; i++)
      if (at[i] >= 0) for (let c = 0; c < width; c++) out[at[i] * width + c] = from[i * width + c]
    return out
  }
  let t = 0
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const [a, b, c] = [at[tris[i]], at[tris[i + 1]], at[tris[i + 2]]]
    if (!(a >= 0 && b >= 0 && c >= 0)) continue
    tris[t++] = a
    tris[t++] = b
    tris[t++] = c
  }
  return {
    n: kept,
    pos: pick(pos, 3),
    col: pick(col, 3),
    nrm: pick(nrm, 3),
    attributes: Object.fromEntries(Object.entries(attributes).map(([name, values]) => [name, pick(values, 1)])),
    tris: tris.slice(0, t),
    dropped: n - kept,
  }
}

function plyResult(st, { onLog }) {
  const { format, faceEl } = st
  const { n, pos, col, nrm, attributes, tris, dropped } = withoutInvalidPoints(st)
  if (dropped)
    onLog?.(
      `PLY: left out ${pluralize(dropped, 'point')} of ${st.n.toLocaleString('en')} without valid coordinates`,
      'warn',
      'Import',
    )
  if (faceEl && tris.length) {
    onLog?.(
      `PLY: read mesh — ${n.toLocaleString('en')} vertices, ${(tris.length / 3).toLocaleString('en')} triangles` +
        `${col ? ', color' : ''}`,
      'info',
      'Import',
    )
    return { attributes, nVerts: n, count: tris.length / 3, pos, idx: tris, ...(col ? { col } : {}) }
  }
  onLog?.(
    `PLY: read ${n.toLocaleString('en')} points (${format}${col ? ', color' : ''}${nrm ? ', normals' : ''})`,
    'info',
    'Import',
  )
  return { attributes, count: n, pos, ...(col ? { col } : {}), ...(nrm ? { nrm } : {}) }
}

/**
 * @param {*} buffer
 * @param {{ onLog?: (msg: string, level?: string, source?: string) => void }} [opts]
 */
export function parsePly(buffer, { onLog } = {}) {
  const bytes =
    typeof buffer === 'string'
      ? new TextEncoder().encode(buffer)
      : buffer instanceof Uint8Array
        ? buffer
        : new Uint8Array(buffer)
  const header = readPlyHeader(bytes)
  const st = plyState(header)
  if (header.format === 'ascii') {
    // The body is text: walk it line by line, element by element.
    const body = plyAsciiBody(st)
    body.push(new TextDecoder().decode(bytes.subarray(header.bodyOffset)))
    body.finish()
  } else plyBinaryBody(st, bytes, header.bodyOffset)
  return plyResult(st, { onLog })
}

// The same reader over injected I/O ({ size, read(start, end), chunks(start) } —
// utils/blobParts.js blobSource): an ASCII body is decoded and parsed chunk by
// chunk and never becomes one string; a binary body is read whole (fixed-stride
// records in an ArrayBuffer, outside the JS heap).
/**
 * @param {*} source
 * @param {{ onLog?: (msg: string, level?: string, source?: string) => void }} [opts]
 */
export async function parsePlySource(source, { onLog } = {}) {
  const head = await source.read(0, Math.min(source.size, 65536))
  const header = readPlyHeader(head)
  if (header.format !== 'ascii') return parsePly(await source.read(0, source.size), { onLog })
  const st = plyState(header)
  const body = plyAsciiBody(st)
  const dec = new TextDecoder()
  for await (const chunk of source.chunks(header.bodyOffset)) body.push(dec.decode(chunk, { stream: true }))
  body.push(dec.decode())
  body.finish()
  return plyResult(st, { onLog })
}
