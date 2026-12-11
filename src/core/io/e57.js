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

/**
 * An E57 file of a flat cloud ({ count, pos, origin?, col? }) as parts (Uint8Array).
 * `color`: write RGB when the cloud has it. `guid`s name the file and the scan (any
 * unique string; a fresh UUID when left out). `crsWkt`: the coordinate system, written
 * as the file's coordinateMetadata. Attributes and normals are not written.
 * @returns {Generator<Uint8Array>}
 */
export function* cloudToE57Parts(
  cloud,
  { color = true, name = 'points', guid = null, scanGuid = null, crsWkt = null, partBytes = PART_BYTES } = {},
) {
  const n = cloud.count ?? cloud.pos.length / 3
  const [gx, gy, gz] = flatAxes(cloud)
  const rgb = color && cloud.col ? cloud.col : null
  const streams = rgb ? 6 : 3
  const recordBytes = 24 + (rgb ? 3 : 0)
  const fixed = PACKET_HEADER_BYTES + 2 * streams
  const perPacket = Math.floor((PACKET_MAX - fixed - 3) / recordBytes)
  const packetBytes = (k) => Math.ceil((fixed + k * recordBytes) / 4) * 4
  const packets = Math.ceil(n / perPacket)
  const lastK = n - (packets - 1) * perPacket
  const sectionLength =
    SECTION_HEADER_BYTES + (packets ? (packets - 1) * packetBytes(perPacket) + packetBytes(lastK) : 0)

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    const x = gx(i),
      y = gy(i),
      z = gz(i)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  if (!n) minX = minY = minZ = maxX = maxY = maxZ = 0

  const uuid = () => `{${globalThis.crypto.randomUUID()}}`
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
  const xml = new TextEncoder().encode(
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
      `<e57Root type="Structure" xmlns="${E57_NS}">` +
      `<formatName type="String">${xmlText('ASTM E57 3D Imaging Data File')}</formatName>` +
      `<guid type="String">${xmlText(guid ?? uuid())}</guid>` +
      '<versionMajor type="Integer">1</versionMajor><versionMinor type="Integer">0</versionMinor>' +
      `<e57LibraryVersion type="String">${xmlText('WebSfM')}</e57LibraryVersion>` +
      (crsWkt ? `<coordinateMetadata type="String">${xmlText(crsWkt)}</coordinateMetadata>` : '') +
      '<data3D type="Vector" allowHeterogeneousChildren="1"><vectorChild type="Structure">' +
      `<guid type="String">${xmlText(scanGuid ?? uuid())}</guid>` +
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
      '</e57Root>\n',
  )
  const xmlLogical = HEADER_BYTES + sectionLength
  const fileLength = Math.ceil((xmlLogical + xml.length) / PAGE_DATA) * PAGE

  const pages = pager(partBytes)
  const header = new Uint8Array(HEADER_BYTES + SECTION_HEADER_BYTES)
  const hv = new DataView(header.buffer)
  header.set(new TextEncoder().encode('ASTM-E57'), 0)
  hv.setUint32(8, 1, true) // major version
  hv.setUint32(12, 0, true) // minor version
  hv.setBigUint64(16, BigInt(fileLength), true)
  hv.setBigUint64(24, BigInt(physicalOffset(xmlLogical)), true)
  hv.setBigUint64(32, BigInt(xml.length), true)
  hv.setBigUint64(40, BigInt(PAGE), true)
  // The CompressedVector section's header: id 1, its logical length, where its data
  // packets start, and no index packet.
  header[HEADER_BYTES] = 1
  hv.setBigUint64(HEADER_BYTES + 8, BigInt(sectionLength), true)
  hv.setBigUint64(HEADER_BYTES + 16, BigInt(physicalOffset(HEADER_BYTES + SECTION_HEADER_BYTES)), true)
  hv.setBigUint64(HEADER_BYTES + 24, 0n, true)
  pages.write(header)

  // Data packets: per packet, x, y and z as little-endian doubles, then the colour
  // channels, one byte per value (an Integer field of 0–255 packs into 8 bits).
  const packet = new Uint8Array(packetBytes(perPacket))
  const pv = new DataView(packet.buffer)
  for (let p = 0; p < packets; p++) {
    const start = p * perPacket
    const k = p === packets - 1 ? lastK : perPacket
    const len = packetBytes(k)
    packet.fill(0, 0, len)
    pv.setUint8(0, 1) // data packet
    pv.setUint8(1, 0) // flags
    pv.setUint16(2, len - 1, true)
    pv.setUint16(4, streams, true)
    for (let s = 0; s < streams; s++) pv.setUint16(PACKET_HEADER_BYTES + 2 * s, s < 3 ? 8 * k : k, true)
    let o = fixed
    for (const get of [gx, gy, gz]) {
      for (let i = 0; i < k; i++, o += 8) pv.setFloat64(o, get(start + i), true)
    }
    if (rgb) for (let c = 0; c < 3; c++) for (let i = 0; i < k; i++) packet[o++] = rgb[(start + i) * 3 + c]
    pages.write(packet.subarray(0, len))
    yield* pages.take()
  }
  pages.write(xml)
  yield* pages.finish()
}
