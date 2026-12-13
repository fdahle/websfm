// ASTM E57 writer: one point cloud (data3D) with Cartesian coordinates as doubles and,
// when the cloud has colour, 8-bit RGB. Written from the standard (ASTM E2807) and
// checked against libE57Format's reader (PDAL readers.e57, CloudCompare).
//
// The file is paged: every 1,020 bytes of content are followed by a 4-byte CRC-32C of
// them, so a "logical" offset (in the content) and a "physical" one (in the file)
// differ. The 48-byte header comes first, then the points as one CompressedVector
// section (a 32-byte section header, then data packets of at most 64 KiB, each with one
// bytestream per field), then the XML that describes them. Every size is known before
// the first byte is written, so the parts stream in order without seeking back.

import { flatAxes } from '../products/flatAxes.js'
import { PART_BYTES } from './parts.js'
import { isGeographic, metresPerCrsUnit } from '../crs.js'

const PAGE = 1024
const PAGE_DATA = 1020
const HEADER_BYTES = 48
const SECTION_HEADER_BYTES = 32
const PACKET_HEADER_BYTES = 6
const PACKET_MAX = 65536
const E57_NS = 'http://www.astm.org/COMMIT/E57/2010-e57-v1.0'

// CRC-32C (Castagnoli, reflected polynomial 0x82F63B78), the page checksum.
let crcTable = null
function crc32c(bytes, start, end) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let c = i
      for (let k = 0; k < 8; k++) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1
      crcTable[i] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** The physical (file) offset of a logical (content) offset. */
export const physicalOffset = (logical) => Math.floor(logical / PAGE_DATA) * PAGE + (logical % PAGE_DATA)

// Content in, pages out: each full 1,020 bytes gets its checksum (stored big-endian, as
// libE57Format writes and checks it), and full pages leave in parts of about PART_BYTES.
function pager(partBytes) {
  const pagesPerPart = Math.max(1, Math.floor(partBytes / PAGE))
  let out = new Uint8Array(pagesPerPart * PAGE)
  let page = 0, // pages filled in `out`
    fill = 0 // bytes of the current page
  const ready = []
  function closePage() {
    const base = page * PAGE
    const crc = crc32c(out, base, base + PAGE_DATA)
    new DataView(out.buffer).setUint32(base + PAGE_DATA, crc, false)
    page++
    fill = 0
    if (page === pagesPerPart) {
      ready.push(out)
      out = new Uint8Array(pagesPerPart * PAGE)
      page = 0
    }
  }
  return {
    write(bytes) {
      let i = 0
      while (i < bytes.length) {
        const n = Math.min(PAGE_DATA - fill, bytes.length - i)
        out.set(bytes.subarray(i, i + n), page * PAGE + fill)
        fill += n
        i += n
        if (fill === PAGE_DATA) closePage()
      }
    },
    // Parts completed so far (taken).
    take() {
      return ready.splice(0)
    },
    // The last page, zero-padded, and whatever is left.
    finish() {
      if (fill) closePage()
      if (page) ready.push(out.subarray(0, page * PAGE))
      return ready.splice(0)
    },
  }
}

const xmlText = (s) => `<![CDATA[${String(s).replaceAll(']]>', ']]]]><![CDATA[>')}]]>`
const xmlFloat = (v) => (Number.isFinite(v) ? v.toExponential(17) : '0')

// Why a cloud in this CRS cannot be written as E57, or null: the standard's cartesian
// coordinates are metres, so a georeferenced cloud in degrees ('geographic') or in feet
// ('units') would be read at the wrong size. `crs`: 'EPSG:…', an EPSG number, or empty (a
// local frame, which is fine). A CRS whose unit is not known yet passes.
export function e57CrsProblem(crs) {
  if (!crs) return null
  const code = typeof crs === 'number' ? `EPSG:${crs}` : String(crs)
  if (isGeographic(code)) return 'geographic'
  const perUnit = metresPerCrsUnit(code)
  return perUnit != null && Math.abs(perUnit - 1) > 1e-9 ? 'units' : null
}

/**
 * An E57 file of a flat cloud ({ count, pos, origin?, col? }) as parts (Uint8Array).
 * `color`: write RGB when the cloud has it. `guid`s name the file and the scan (any
 * unique string; a fresh UUID when left out). `crsWkt`: the coordinate system, written
 * as the file's coordinateMetadata. Attributes and normals are not written.
 * @returns {Generator<Uint8Array>}
 */
export function* cloudToE57Parts(cloud, { color = true, ...opts } = {}) {
  const n = cloud.count ?? cloud.pos.length / 3
  const [gx, gy, gz] = flatAxes(cloud)
  const rgb = color && cloud.col ? cloud.col : null
  const w = createE57Writer({ ...opts, rgb: !!rgb, count: n })
  yield* w.push(n, gx, gy, gz, rgb)
  yield* w.finish().parts
}

/**
 * An E57 written point batch by point batch, for a cloud that is never in memory whole
 * (a streamed cloud's octree, core/lod/exportStream.js). `rgb`: whether the points carry
 * colour (decided before the first batch, as the packet layout depends on it). `count`:
 * the number of points, when it is known before the first batch; the file header then
 * leaves first. When it is not, the first part is held back and returned by `finish()`
 * as `head`, its header filled in and its page checksum written again: the caller puts
 * it first.
 *
 * `push(n, getX, getY, getZ, col)` → the parts completed; `finish()` → { head, parts, count }.
 */
export function createE57Writer({
  rgb = false,
  count = null,
  name = 'points',
  guid = null,
  scanGuid = null,
  crsWkt = null,
  partBytes = PART_BYTES,
} = {}) {
  const streams = rgb ? 6 : 3
  const recordBytes = 24 + (rgb ? 3 : 0)
  const fixed = PACKET_HEADER_BYTES + 2 * streams
  const perPacket = Math.floor((PACKET_MAX - fixed - 3) / recordBytes)
  const packetBytes = (k) => Math.ceil((fixed + k * recordBytes) / 4) * 4
  // The section's length for `n` points, in full packets and the one partly filled.
  const sectionFor = (n) => {
    const packets = Math.ceil(n / perPacket)
    return (
      SECTION_HEADER_BYTES +
      (packets ? (packets - 1) * packetBytes(perPacket) + packetBytes(n - (packets - 1) * perPacket) : 0)
    )
  }
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  let written = 0

  const pages = pager(partBytes)
  const hold = count == null
  let head = null
  const take = () => {
    const parts = pages.take()
    if (hold && !head && parts.length) head = parts.shift()
    return parts
  }
  // The file header and the section header, for `n` points and an XML of `xmlLength` bytes.
  function headerBytes(n, xmlLength) {
    const sectionLength = sectionFor(n)
    const xmlLogical = HEADER_BYTES + sectionLength
    const header = new Uint8Array(HEADER_BYTES + SECTION_HEADER_BYTES)
    const hv = new DataView(header.buffer)
    header.set(new TextEncoder().encode('ASTM-E57'), 0)
    hv.setUint32(8, 1, true) // major version
    hv.setUint32(12, 0, true) // minor version
    hv.setBigUint64(16, BigInt(Math.ceil((xmlLogical + xmlLength) / PAGE_DATA) * PAGE), true) // file length
    hv.setBigUint64(24, BigInt(physicalOffset(xmlLogical)), true)
    hv.setBigUint64(32, BigInt(xmlLength), true)
    hv.setBigUint64(40, BigInt(PAGE), true)
    // The CompressedVector section's header: id 1, its logical length, where its data
    // packets start, and no index packet.
    header[HEADER_BYTES] = 1
    hv.setBigUint64(HEADER_BYTES + 8, BigInt(sectionLength), true)
    hv.setBigUint64(HEADER_BYTES + 16, BigInt(physicalOffset(HEADER_BYTES + SECTION_HEADER_BYTES)), true)
    hv.setBigUint64(HEADER_BYTES + 24, 0n, true)
    return header
  }
  const uuid = () => `{${globalThis.crypto.randomUUID()}}`
  const fileGuid = guid ?? uuid(),
    scan = scanGuid ?? uuid()
  function xmlBytes(n, [minX, minY, minZ], [maxX, maxY, maxZ], pad = 0) {
    const colourFields = rgb
      ? ['Red', 'Green', 'Blue'].map((c) => `<color${c} type="Integer" minimum="0" maximum="255"/>`).join('')
      : ''
    const colourLimits = rgb
      ? '<colorLimits type="Structure">' +
        ['Red', 'Green', 'Blue']
          .map(
            (c) =>
              `<color${c}Minimum type="Integer">0</color${c}Minimum>` +
              `<color${c}Maximum type="Integer">255</color${c}Maximum>`,
          )
          .join('') +
        '</colorLimits>'
      : ''
    const bound = (k, v) => `<${k} type="Float">${xmlFloat(v)}</${k}>`
    return new TextEncoder().encode(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        `<e57Root type="Structure" xmlns="${E57_NS}">` +
        `<formatName type="String">${xmlText('ASTM E57 3D Imaging Data File')}</formatName>` +
        `<guid type="String">${xmlText(fileGuid)}</guid>` +
        '<versionMajor type="Integer">1</versionMajor><versionMinor type="Integer">0</versionMinor>' +
        `<e57LibraryVersion type="String">${xmlText('WebSfM')}</e57LibraryVersion>` +
        (crsWkt ? `<coordinateMetadata type="String">${xmlText(crsWkt)}</coordinateMetadata>` : '') +
        '<data3D type="Vector" allowHeterogeneousChildren="1"><vectorChild type="Structure">' +
        `<guid type="String">${xmlText(scan)}</guid>` +
        `<name type="String">${xmlText(name)}</name>` +
        '<cartesianBounds type="Structure">' +
        bound('xMinimum', minX) +
        bound('xMaximum', maxX) +
        bound('yMinimum', minY) +
        bound('yMaximum', maxY) +
        bound('zMinimum', minZ) +
        bound('zMaximum', maxZ) +
        '</cartesianBounds>' +
        colourLimits +
        `<points type="CompressedVector" fileOffset="${physicalOffset(HEADER_BYTES)}" recordCount="${n}">` +
        '<prototype type="Structure">' +
        '<cartesianX type="Float"/><cartesianY type="Float"/><cartesianZ type="Float"/>' +
        colourFields +
        '</prototype><codecs type="Vector" allowHeterogeneousChildren="1"/></points>' +
        '</vectorChild></data3D>' +
        '<images2D type="Vector" allowHeterogeneousChildren="1"/>' +
        '</e57Root>' +
        ' '.repeat(pad) +
        '\n',
    )
  }
  // With the count known, the XML gets the length of its widest bounds (padded after its
  // root element), so the header is final before the first point; otherwise the header
  // is a placeholder of the same length.
  const widest = [-Number.MAX_VALUE, -Number.MAX_VALUE, -Number.MAX_VALUE]
  const reserved = hold ? 0 : xmlBytes(count, widest, widest).length
  pages.write(hold ? new Uint8Array(HEADER_BYTES + SECTION_HEADER_BYTES) : headerBytes(count, reserved))

  // Data packets: per packet, x, y and z as little-endian doubles, then the colour
  // channels, one byte per value (an Integer field of 0–255 packs into 8 bits). Points
  // wait in `stage` until a packet is full.
  const stage = [new Float64Array(perPacket), new Float64Array(perPacket), new Float64Array(perPacket)]
  const stageRgb = rgb ? new Uint8Array(3 * perPacket) : null
  let staged = 0
  const packet = new Uint8Array(packetBytes(perPacket))
  const pv = new DataView(packet.buffer)
  function writePacket(k) {
    const len = packetBytes(k)
    packet.fill(0, 0, len)
    pv.setUint8(0, 1) // data packet
    pv.setUint8(1, 0) // flags
    pv.setUint16(2, len - 1, true)
    pv.setUint16(4, streams, true)
    for (let s = 0; s < streams; s++) pv.setUint16(PACKET_HEADER_BYTES + 2 * s, s < 3 ? 8 * k : k, true)
    let o = fixed
    for (const axis of stage) for (let i = 0; i < k; i++, o += 8) pv.setFloat64(o, axis[i], true)
    if (rgb) for (let c = 0; c < 3; c++) for (let i = 0; i < k; i++) packet[o++] = stageRgb[i * 3 + c]
    pages.write(packet.subarray(0, len))
    staged = 0
  }
  return {
    push(n, gx, gy, gz, col = null) {
      for (let i = 0; i < n; i++) {
        const p = [gx(i), gy(i), gz(i)]
        for (let k = 0; k < 3; k++) {
          stage[k][staged] = p[k]
          if (p[k] < lo[k]) lo[k] = p[k]
          if (p[k] > hi[k]) hi[k] = p[k]
        }
        if (rgb) {
          stageRgb[staged * 3] = col ? col[i * 3] : 0
          stageRgb[staged * 3 + 1] = col ? col[i * 3 + 1] : 0
          stageRgb[staged * 3 + 2] = col ? col[i * 3 + 2] : 0
        }
        if (++staged === perPacket) writePacket(perPacket)
      }
      written += n
      return take()
    },
    finish() {
      if (count != null && written !== count)
        throw new Error(`E57: ${written} points written of the ${count} announced`)
      if (staged) writePacket(staged)
      const box = written
        ? [lo, hi]
        : [
            [0, 0, 0],
            [0, 0, 0],
          ]
      let xml = xmlBytes(written, ...box)
      if (!hold) xml = xmlBytes(written, ...box, reserved - xml.length)
      pages.write(xml)
      const parts = pages.finish()
      if (hold) {
        if (!head) head = parts.shift()
        // The header goes into the first page, whose checksum is then written again.
        head.set(headerBytes(written, xml.length), 0)
        new DataView(head.buffer, head.byteOffset).setUint32(PAGE_DATA, crc32c(head, 0, PAGE_DATA), false)
      }
      return { head: hold ? head : null, parts, count: written }
    },
  }
}
