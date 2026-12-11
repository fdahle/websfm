import { describe, expect, it } from 'vitest'
import { cloudToE57Parts, physicalOffset } from './e57.js'

// An E57 file read back by the standard's rules, written here independently of the
// writer: the page checksums (bit by bit, checked on the standard check value), the
// header, the CompressedVector section and its data packets, and the XML.

function crc32cBitwise(bytes) {
  let c = 0xffffffff
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1
  }
  return (c ^ 0xffffffff) >>> 0
}

function join(source) {
  const parts = [...source]
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

// → { file, logical (the content without checksums), header, xml, records }
function readE57(file) {
  expect(file.length % 1024).toBe(0)
  const logical = new Uint8Array((file.length / 1024) * 1020)
  for (let p = 0; p < file.length / 1024; p++) {
    const page = file.subarray(p * 1024, p * 1024 + 1020)
    const stored = new DataView(file.buffer, file.byteOffset + p * 1024 + 1020, 4).getUint32(0, false)
    expect(stored, `page ${p}`).toBe(crc32cBitwise(page))
    logical.set(page, p * 1020)
  }
  const dv = new DataView(logical.buffer)
  const toLogical = (phys) => Math.floor(phys / 1024) * 1020 + (phys % 1024)
  const header = {
    signature: new TextDecoder().decode(logical.subarray(0, 8)),
    major: dv.getUint32(8, true),
    minor: dv.getUint32(12, true),
    length: Number(dv.getBigUint64(16, true)),
    xmlOffset: Number(dv.getBigUint64(24, true)),
    xmlLength: Number(dv.getBigUint64(32, true)),
    pageSize: Number(dv.getBigUint64(40, true)),
  }
  const xmlStart = toLogical(header.xmlOffset)
  const xml = new TextDecoder().decode(logical.subarray(xmlStart, xmlStart + header.xmlLength))
  const fileOffset = Number(/<points type="CompressedVector" fileOffset="(\d+)"/.exec(xml)[1])
  const recordCount = Number(/recordCount="(\d+)"/.exec(xml)[1])
  const s = toLogical(fileOffset)
  expect(logical[s]).toBe(1) // a CompressedVector section
  const sectionLength = Number(dv.getBigUint64(s + 8, true))
  const dataStart = toLogical(Number(dv.getBigUint64(s + 16, true)))
  expect(Number(dv.getBigUint64(s + 24, true))).toBe(0) // no index packet
  // Data packets, one bytestream per field.
  const streams = []
  let o = dataStart
  while (o < s + sectionLength) {
    expect(logical[o]).toBe(1) // a data packet
    const len = dv.getUint16(o + 2, true) + 1
    expect(len % 4).toBe(0)
    expect(len).toBeLessThanOrEqual(65536)
    const count = dv.getUint16(o + 4, true)
    let b = o + 6 + 2 * count
    for (let k = 0; k < count; k++) {
      const n = dv.getUint16(o + 6 + 2 * k, true)
      ;(streams[k] ??= []).push(logical.slice(b, b + n))
      b += n
    }
    o += len
  }
  expect(o).toBe(s + sectionLength)
  const bytes = streams.map(join)
  const doubles = (u8) => new Float64Array(u8.buffer, 0, u8.length / 8)
  return {
    header,
    xml,
    recordCount,
    x: doubles(bytes[0]),
    y: doubles(bytes[1]),
    z: doubles(bytes[2]),
    rgb: bytes.slice(3),
  }
}

describe('cloudToE57Parts', () => {
  it('computes CRC-32C as the standard check value says', () => {
    expect(crc32cBitwise(new TextEncoder().encode('123456789'))).toBe(0xe3069283)
  })

  it('writes every coordinate and colour in checksummed pages', () => {
    const n = 7000 // three data packets
    const pos = new Float64Array(3 * n),
      col = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      pos.set([500000 + i * 0.001, 5400000 - i, Math.sin(i)], 3 * i)
      col.set([i % 256, (i * 3) % 256, 255 - (i % 256)], 3 * i)
    }
    // Small parts, so pages and packets cross part boundaries.
    const parts = [...cloudToE57Parts({ count: n, pos, col }, { name: 'site <1>', guid: 'g1', partBytes: 4096 })]
    expect(parts.length).toBeGreaterThan(10)
    const file = join(parts)
    const e = readE57(file)
    expect(e.header).toMatchObject({ signature: 'ASTM-E57', major: 1, minor: 0, pageSize: 1024 })
    expect(e.header.length).toBe(file.length)
    expect(e.recordCount).toBe(n)
    expect(e.xml).toContain('xmlns="http://www.astm.org/COMMIT/E57/2010-e57-v1.0"')
    expect(e.xml).toContain('<name type="String"><![CDATA[site <1>]]></name>')
    expect(e.xml).toContain('<colorRed type="Integer" minimum="0" maximum="255"/>')
    expect(Array.from(e.x)).toEqual(Array.from({ length: n }, (_, i) => pos[3 * i]))
    expect(Array.from(e.y)).toEqual(Array.from({ length: n }, (_, i) => pos[3 * i + 1]))
    expect(Array.from(e.z)).toEqual(Array.from({ length: n }, (_, i) => pos[3 * i + 2]))
    expect(e.rgb).toHaveLength(3)
    for (let c = 0; c < 3; c++)
      expect(Array.from(e.rgb[c])).toEqual(Array.from({ length: n }, (_, i) => col[3 * i + c]))
    // The bounds are the points' own.
    expect(e.xml).toMatch(/<yMinimum type="Float">([^<]+)</)
    expect(Number(/<yMinimum type="Float">([^<]+)</.exec(e.xml)[1])).toBe(5400000 - (n - 1))
  })

  it('writes positions stored relative to an origin as absolute, and no colour fields without colour', () => {
    const origin = [1000, 2000, 3000]
    const pos = new Float32Array([0, 0, 0, 1.5, -2, 0.25])
    const e = readE57(join(cloudToE57Parts({ count: 2, pos, origin }, { crsWkt: 'PROJCS["x"]' })))
    expect(Array.from(e.x)).toEqual([1000, 1001.5])
    expect(Array.from(e.y)).toEqual([2000, 1998])
    expect(Array.from(e.z)).toEqual([3000, 3000.25])
    expect(e.rgb).toHaveLength(0)
    expect(e.xml).not.toContain('colorRed')
    expect(e.xml).toContain('<coordinateMetadata type="String"><![CDATA[PROJCS["x"]]]></coordinateMetadata>')
  })

  it('leaves colour out when asked', () => {
    const e = readE57(
      join(
        cloudToE57Parts(
          { count: 1, pos: new Float64Array([1, 2, 3]), col: new Uint8Array([9, 9, 9]) },
          { color: false },
        ),
      ),
    )
    expect(e.rgb).toHaveLength(0)
  })

  it('maps logical offsets past each 1,020-byte page body', () => {
    expect(physicalOffset(0)).toBe(0)
    expect(physicalOffset(1019)).toBe(1019)
    expect(physicalOffset(1020)).toBe(1024)
    expect(physicalOffset(2041)).toBe(2049)
  })
})
