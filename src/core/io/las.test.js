// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cloudToLasParts, parseLas, parseLasSource, readLasHeader } from './las.js'
import { blobSource } from '../../utils/blobParts.js'
import { joinParts } from './parts.js'

// The writers yield bounded parts (core/io/parts.js); these join them for small fixtures.
const cloudToLas = (...a) => joinParts(cloudToLasParts(...a))

// Survey-scale coordinates (UTM-ish) so the scale/offset quantization is exercised
// where it matters.
const PTS = [
  { x: 500000.123, y: 7100000.456, z: 812.789, color: [10, 200, 30] },
  { x: 500123.987, y: 7100456.321, z: 640.5, color: [255, 0, 128] },
  { x: 500250.5, y: 7100250.25, z: 700.0, color: [0, 0, 0] },
]

describe('cloudToLas (LAS 1.2 writer)', () => {
  it('writes spec-correct header fields', () => {
    const las = cloudToLas(PTS)
    const dv = new DataView(las.buffer)
    expect(String.fromCharCode(las[0], las[1], las[2], las[3])).toBe('LASF')
    expect(las[24]).toBe(1) // version major
    expect(las[25]).toBe(2) // version minor
    expect(dv.getUint16(94, true)).toBe(227) // header size
    expect(dv.getUint32(96, true)).toBe(227) // offset to points (no VLR)
    expect(dv.getUint32(100, true)).toBe(0) // VLR count
    expect(las[104]).toBe(2) // point format 2
    expect(dv.getUint16(105, true)).toBe(26) // record length
    expect(dv.getUint32(107, true)).toBe(3) // legacy point count
    expect(dv.getUint32(111, true)).toBe(3) // points by return[0]
    // Real-world bbox: max x at 179, min x at 187.
    expect(dv.getFloat64(179, true)).toBeCloseTo(500250.5, 6)
    expect(dv.getFloat64(187, true)).toBeCloseTo(500000.123, 6)
    expect(dv.getFloat64(219, true)).toBeCloseTo(640.5, 6) // min z
    expect(las.length).toBe(227 + 3 * 26)
  })

  it('writes a GeoKeyDirectory VLR when an EPSG code is given', () => {
    const las = cloudToLas(PTS, { crsCode: 32633 })
    const dv = new DataView(las.buffer)
    expect(dv.getUint32(100, true)).toBe(1) // one VLR
    const off = dv.getUint32(96, true)
    expect(off).toBeGreaterThan(227)
    // VLR header at 227: user id + record id 34735.
    const userId = new TextDecoder().decode(las.slice(229, 229 + 15))
    expect(userId).toBe('LASF_Projection')
    expect(dv.getUint16(227 + 18, true)).toBe(34735)
    // GeoKey directory body: version header then a 3072 (ProjectedCSType) key = 32633.
    const bodyOff = 227 + 54
    expect(dv.getUint16(bodyOff, true)).toBe(1)
    const nKeys = dv.getUint16(bodyOff + 6, true)
    const keys = []
    for (let i = 0; i < nKeys; i++) {
      keys.push([0, 1, 2, 3].map((j) => dv.getUint16(bodyOff + 8 + i * 8 + j * 2, true)))
    }
    expect(keys).toContainEqual([3072, 0, 1, 32633])
  })

  it('round-trips coordinates within the scale quantum and colors exactly', () => {
    const las = cloudToLas(PTS, { crsCode: 4326, geographic: true })
    const dv = new DataView(las.buffer)
    const scaleX = dv.getFloat64(131, true)
    const out = parseLas(las)
    expect(out.count).toBe(3)
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(out.pos[i * 3] - PTS[i].x)).toBeLessThanOrEqual(scaleX / 2 + 1e-9)
      expect(Math.abs(out.pos[i * 3 + 2] - PTS[i].z)).toBeLessThanOrEqual(1e-4 / 2 + 1e-9)
      expect([out.col[i * 3], out.col[i * 3 + 1], out.col[i * 3 + 2]]).toEqual(PTS[i].color)
    }
    // mm-ish precision floor on survey coords
    expect(scaleX).toBeLessThan(1e-3)
  })

  it('reads 8-bit colours stored in the 16-bit fields instead of turning them black', () => {
    const las = cloudToLas(PTS, { crsCode: 4326, geographic: true })
    const dv = new DataView(las.buffer)
    const first = dv.getUint32(96, true),
      stride = dv.getUint16(105, true)
    // Rewrite every record's RGB as plain 0–255 values, as many writers do.
    PTS.forEach((p, i) => p.color.forEach((c, k) => dv.setUint16(first + i * stride + 20 + k * 2, c, true)))
    const out = parseLas(las)
    for (let i = 0; i < 3; i++) expect([out.col[i * 3], out.col[i * 3 + 1], out.col[i * 3 + 2]]).toEqual(PTS[i].color)
  })

  it('accepts the flat dense shape', () => {
    const flat = {
      count: 2,
      pos: Float32Array.from([1, 2, 3, 4, 5, 6]),
      col: Uint8Array.from([9, 8, 7, 6, 5, 4]),
    }
    const out = parseLas(cloudToLas(flat))
    expect(out.count).toBe(2)
    expect(out.pos[3]).toBeCloseTo(4, 3)
    expect([...out.col]).toEqual([9, 8, 7, 6, 5, 4])
  })

  it('writes colorless clouds with a neutral gray', () => {
    const out = parseLas(cloudToLas({ count: 1, pos: Float64Array.from([1, 2, 3]) }))
    expect([out.col[0], out.col[1], out.col[2]]).toEqual([200, 200, 200])
  })
})

describe('parseLas (reader)', () => {
  it('honors the header record length over the format stride (format 3 fixture)', () => {
    // Hand-built 1.2 fixture: point format 3 (xyz + intensity + flags + GPS f64 +
    // RGB), record length padded to 40 bytes — the reader must step by the header
    // value, not a per-format constant.
    const RECORD = 40
    const buf = new Uint8Array(227 + 2 * RECORD)
    const dv = new DataView(buf.buffer)
    buf.set([0x4c, 0x41, 0x53, 0x46], 0) // LASF
    buf[24] = 1
    buf[25] = 2
    dv.setUint16(94, 227, true)
    dv.setUint32(96, 227, true)
    buf[104] = 3
    dv.setUint16(105, RECORD, true)
    dv.setUint32(107, 2, true)
    dv.setFloat64(131, 0.01, true)
    dv.setFloat64(139, 0.01, true)
    dv.setFloat64(147, 0.01, true)
    dv.setFloat64(155, 100, true)
    dv.setFloat64(163, 200, true)
    dv.setFloat64(171, 300, true)
    for (let i = 0; i < 2; i++) {
      const p = 227 + i * RECORD
      dv.setInt32(p, 1000 * (i + 1), true) // x = 100 + 10(i+1)
      dv.setInt32(p + 4, 2000 * (i + 1), true) // y = 200 + 20(i+1)
      dv.setInt32(p + 8, 50, true) // z = 300.5
      dv.setUint16(p + 28, (40 + i) << 8, true) // R (format 3: after GPS time at 20)
      dv.setUint16(p + 30, 50 << 8, true)
      dv.setUint16(p + 32, 60 << 8, true)
    }
    const out = parseLas(buf)
    expect(out.count).toBe(2)
    expect(out.pos[0]).toBeCloseTo(110, 9)
    expect(out.pos[3]).toBeCloseTo(120, 9)
    expect(out.pos[4]).toBeCloseTo(240, 9)
    expect(out.pos[5]).toBeCloseTo(300.5, 9)
    expect(out.col[0]).toBe(40)
    expect(out.col[3]).toBe(41)
    expect(out.col[5]).toBe(60)
  })

  it('rejects LAZ (high bit on the point format) with a clear error', () => {
    const las = cloudToLas(PTS)
    las[104] |= 0x80
    expect(() => parseLas(las)).toThrow(/LAZ/)
  })

  it('rejects non-LAS bytes', () => {
    expect(() =>
      parseLas(new TextEncoder().encode('ply\nnot a las file at all — needs some length padding here')),
    ).toThrow(/LASF/)
  })

  it('reads a colorless format (0) without a col buffer', () => {
    // Rewrite the writer output down to format 0 (20-byte records, xyz only).
    const src = cloudToLas(PTS)
    const sdv = new DataView(src.buffer)
    const RECORD = 20
    const buf = new Uint8Array(227 + 3 * RECORD)
    buf.set(src.slice(0, 227), 0)
    const dv = new DataView(buf.buffer)
    buf[104] = 0
    dv.setUint16(105, RECORD, true)
    for (let i = 0; i < 3; i++) {
      buf.set(src.slice(227 + i * 26, 227 + i * 26 + RECORD), 227 + i * RECORD)
    }
    const out = parseLas(buf)
    expect(out.count).toBe(3)
    expect(out.col).toBeUndefined()
    expect(Math.abs(out.pos[0] - PTS[0].x)).toBeLessThan(sdv.getFloat64(131, true))
  })
})

describe('untrusted LAS headers', () => {
  it.each([
    [105, 0, 16, 'record length'],
    [105, 12, 16, 'record length'],
    [94, 10, 16, 'header'],
    [96, 999999, 32, 'offset'],
    [100, 999999, 32, 'VLR count'],
  ])('rejects malformed field at %i', (offset, value, bits, message) => {
    const bytes = cloudToLas(PTS)
    const view = new DataView(bytes.buffer)
    view[`setUint${bits}`](offset, value, true)
    expect(() => parseLas(bytes)).toThrow(message)
  })
  it('rejects a VLR payload extending into the point records', () => {
    const bytes = cloudToLas(PTS, { crsCode: 3031 })
    new DataView(bytes.buffer).setUint16(227 + 20, 65535, true)
    expect(() => parseLas(bytes)).toThrow('VLR payload')
  })
})

describe('point attributes in LAS', () => {
  // Survey-sized flat cloud with a computed distance (NaN = beyond the cutoff).
  const flat = (attributes) => ({
    count: 3,
    pos: new Float64Array([500000.1, 7100000.2, 10, 500001.3, 7100001.4, 11, 500002.5, 7100002.6, 12]),
    col: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    attributes,
  })
  const vlrAt = (bytes, k = 0) => {
    // Walk the VLR directory from the end of the header (its size at byte 94) to VLR k.
    const dv = new DataView(bytes.buffer)
    let p = dv.getUint16(94, true)
    for (let i = 0; i < k; i++) p += 54 + dv.getUint16(p + 20, true)
    return {
      userId: new TextDecoder().decode(bytes.slice(p + 2, p + 18)).replace(/\0+$/, ''),
      recordId: dv.getUint16(p + 18, true),
      length: dv.getUint16(p + 20, true),
      body: p + 54,
    }
  }

  it('writes a non-LAS attribute as an extra-bytes field (VLR + record layout)', () => {
    const distance = Float32Array.from([0.25, -1.5, NaN])
    const las = cloudToLas(flat({ distance }))
    const dv = new DataView(las.buffer)
    // LAS 1.4, where the extra-bytes VLR is defined (PDAL ignores it in a 1.2 file),
    // with the legacy point format and both point counts.
    expect(las[25]).toBe(4)
    expect(dv.getUint16(94, true)).toBe(375)
    expect(dv.getUint16(6, true) & 0x10).toBe(0) // CRS as GeoTIFF keys, not WKT
    expect(las[104]).toBe(2) // still point format 2
    expect(dv.getUint16(105, true)).toBe(26 + 4) // + one float32
    expect(dv.getUint32(107, true)).toBe(3) // legacy point count
    expect(dv.getBigUint64(247, true)).toBe(3n) // LAS 1.4 point count
    expect(dv.getBigUint64(255, true)).toBe(3n) // LAS 1.4 points by return[0]
    expect(dv.getUint32(100, true)).toBe(1)
    const v = vlrAt(las)
    expect(v).toMatchObject({ userId: 'LASF_Spec', recordId: 4, length: 192 })
    expect(las[v.body + 2]).toBe(9) // data_type 9 = float
    expect(las[v.body + 3]).toBe(0) // options: none
    expect(new TextDecoder().decode(las.slice(v.body + 4, v.body + 12))).toBe('distance')
    expect(las[v.body + 12]).toBe(0) // name is NUL-padded
    const off = dv.getUint32(96, true)
    expect(off).toBe(375 + 54 + 192)
    expect(dv.getFloat32(off + 26, true)).toBe(0.25) // first record, after the 26 standard bytes
    expect(dv.getFloat32(off + 30 + 26, true)).toBe(-1.5) // second record (30-byte stride)
    expect(las.length).toBe(off + 3 * 30)
  })

  it('reads its extra bytes back with their type (Float32 exact, NaN kept)', () => {
    const distance = Float32Array.from([0.25, -1.5, NaN])
    const height = Float64Array.from([1e-9, 2.5, -3])
    const out = parseLas(cloudToLas(flat({ distance, height })))
    expect(out.attributes.distance).toBeInstanceOf(Float32Array)
    expect([...out.attributes.distance]).toEqual([0.25, -1.5, NaN])
    expect(out.attributes.height).toBeInstanceOf(Float64Array)
    expect([...out.attributes.height]).toEqual([1e-9, 2.5, -3])
    expect([...out.col]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('puts standard LAS attributes into their own fields, not extra bytes', () => {
    const attrs = {
      intensity: Uint16Array.from([0, 1000, 65535]),
      classification: Uint8Array.from([2, 6, 31]),
      returnNumber: Uint8Array.from([1, 2, 1]),
      numberOfReturns: Uint8Array.from([1, 2, 1]),
      withheld: Uint8Array.from([0, 1, 0]),
      scanAngle: Float32Array.from([-12, 0, 45]),
      pointSourceId: Uint16Array.from([7, 7, 9]),
    }
    const las = cloudToLas(flat(attrs))
    const dv = new DataView(las.buffer)
    expect(dv.getUint32(100, true)).toBe(0) // no extra-bytes VLR
    expect(dv.getUint16(105, true)).toBe(26)
    expect(dv.getUint32(111, true)).toBe(2) // points by return: 2 first returns
    expect(dv.getUint32(115, true)).toBe(1) // 1 second return
    const p = 227 + 26 // second record
    expect(dv.getUint16(p + 12, true)).toBe(1000)
    expect(las[p + 14]).toBe(2 | (2 << 3))
    expect(las[p + 15]).toBe(6 | (1 << 7)) // class 6, withheld flag
    const out = parseLas(las)
    for (const [k, v] of Object.entries(attrs)) expect([...out.attributes[k]]).toEqual([...v])
  })

  it('switches to point format 3 for a GPS time', () => {
    const gpsTime = Float64Array.from([1e9 + 0.125, 1e9 + 0.25, 1e9 + 0.5])
    const las = cloudToLas(flat({ gpsTime }))
    const dv = new DataView(las.buffer)
    expect(las[104]).toBe(3)
    expect(dv.getUint16(105, true)).toBe(34)
    const out = parseLas(las)
    expect([...out.attributes.gpsTime]).toEqual([...gpsTime])
    expect([...out.col]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('says in the header whether GPS times are standard or week seconds', () => {
    // Global encoding bit 0 (u16 at byte 6): adjusted standard GPS time.
    const encoding = (las) => new DataView(las.buffer, las.byteOffset).getUint16(6, true)
    expect(encoding(cloudToLas(flat({ gpsTime: Float64Array.from([3.2e8, 3.2e8 + 1, 3.2e8 + 2]) }))) & 1).toBe(1)
    expect(encoding(cloudToLas(flat({ gpsTime: Float64Array.from([86400, 86401, 86402]) }))) & 1).toBe(0)
  })

  it('a standard name whose values do not fit its field goes to extra bytes and wins on read', () => {
    // LAS 1.4 class 40 does not fit format 2's 5 bits; a 0–1 float intensity is not a u16.
    const classification = Uint8Array.from([2, 40, 6])
    const intensity = Float64Array.from([0.1, 0.5, 1])
    const las = cloudToLas(flat({ classification, intensity }))
    const dv = new DataView(las.buffer)
    expect(dv.getUint16(105, true)).toBe(26 + 1 + 8)
    const out = parseLas(las)
    expect([...out.attributes.classification]).toEqual([2, 40, 6])
    expect([...out.attributes.intensity]).toEqual([0.1, 0.5, 1])
  })

  it('round-trips an imported LAS cloud (every attribute the reader made)', () => {
    const first = parseLas(
      cloudToLas(flat({ gpsTime: Float64Array.from([1, 2, 3]), distance: Float32Array.from([1, 2, 3]) })),
    )
    const again = parseLas(cloudToLas(first))
    expect(Object.keys(again.attributes).sort()).toEqual(Object.keys(first.attributes).sort())
    for (const [k, v] of Object.entries(first.attributes)) expect([...again.attributes[k]]).toEqual([...v])
  })

  it('applies an extra-bytes scale/offset written by another tool', () => {
    const las = cloudToLas(flat({ height: Int16Array.from([100, -200, 300]) }))
    const v = vlrAt(las)
    const dv = new DataView(las.buffer)
    las[v.body + 3] = 8 | 16 // options: scale + offset present
    dv.setFloat64(v.body + 112, 0.01, true)
    dv.setFloat64(v.body + 136, 1000, true)
    const out = parseLas(las)
    expect(out.attributes.height).toBeInstanceOf(Float64Array)
    expect(out.attributes.height[0]).toBeCloseTo(1001, 9)
    expect(out.attributes.height[1]).toBeCloseTo(998, 9)
  })

  it('attributes:false writes the plain format-2 file', () => {
    const las = cloudToLas(flat({ distance: Float32Array.from([1, 2, 3]) }), { attributes: false })
    expect(new DataView(las.buffer).getUint16(105, true)).toBe(26)
  })
})

describe('cloudToLasParts / parseLasSource — chunked both ways', () => {
  const n = 2500
  const flat = (attributes) => ({
    count: n,
    pos: Float64Array.from({ length: n * 3 }, (_, i) => 500000 + Math.sin(i) * 1000),
    col: Uint8Array.from({ length: n * 3 }, (_, i) => (i * 13) % 256),
    ...(attributes ? { attributes } : {}),
  })
  const attrs = {
    gpsTime: Float64Array.from({ length: n }, (_, i) => i * 0.01),
    classification: Uint8Array.from({ length: n }, (_, i) => i % 40), // > 31 ⇒ extra bytes
    distance: Float32Array.from({ length: n }, (_, i) => i / 3),
  }
  const memSource = (bytes) => blobSource(new Blob([bytes]), 'x.las')
  const plain = (r) => JSON.parse(JSON.stringify(r, (k, v) => (ArrayBuffer.isView(v) ? [v.constructor.name, ...v] : v)))

  it('splits records into bounded parts without changing a byte', () => {
    const parts = [...cloudToLasParts(flat(attrs), { partBytes: 4096 })]
    expect(parts.length).toBeGreaterThan(10)
    for (const p of parts.slice(1)) expect(p.length).toBeLessThanOrEqual(4096)
    expect(joinParts(parts)).toEqual(cloudToLas(flat(attrs)))
  })

  for (const [name, bytes] of [
    ['plain', () => cloudToLas(flat())],
    ['attributes + extra bytes + GPS time', () => cloudToLas(flat(attrs))],
    [
      '8-bit colour words',
      () => {
        const b = cloudToLas(flat()).slice()
        const dv = new DataView(b.buffer),
          off = dv.getUint32(96, true),
          rl = dv.getUint16(105, true)
        for (let i = 0; i < n; i++)
          for (let c = 0; c < 3; c++) dv.setUint16(off + i * rl + 20 + c * 2, (i + c) % 256, true)
        return b
      },
    ],
    ['truncated', () => cloudToLas(flat()).slice(0, -100)],
  ]) {
    it(`${name}: parseLasSource (tiny slices) equals parseLas`, async () => {
      const b = bytes()
      const whole = parseLas(b)
      expect(plain(await parseLasSource(memSource(b), { chunkBytes: 100 }))).toEqual(plain(whole))
    })
  }

  it('refuses LAZ like parseLas', async () => {
    const b = cloudToLas(flat()).slice()
    b[104] |= 0x80
    await expect(parseLasSource(memSource(b))).rejects.toThrow(/LAZ/)
  })
})

// The decoder leaves out a field at the writers' value for a missing one (0, or return
// 1 of 1), so the records written back are the records read — whatever the returns held.
describe('LAS return numbers round trip', () => {
  const cloud = (attributes) => ({
    count: 3,
    pos: Float64Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2]),
    col: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ...(attributes ? { attributes } : {}),
  })
  const records = (las) => [...las.subarray(new DataView(las.buffer, las.byteOffset).getUint32(96, true))]
  const byReturn = (las) => {
    const dv = new DataView(las.buffer, las.byteOffset)
    return [0, 1, 2, 3, 4].map((k) => dv.getUint32(111 + 4 * k, true))
  }

  it('a file whose returns are all 0 keeps them, and writes 0 again', () => {
    const first = cloudToLas(
      cloud({
        returnNumber: new Uint8Array(3),
        numberOfReturns: new Uint8Array(3),
        intensity: Uint16Array.from([5, 6, 7]),
      }),
    )
    expect(first[227 + 14]).toBe(0)
    expect(byReturn(first)).toEqual([0, 0, 0, 0, 0])
    const read = parseLas(first)
    expect([...read.attributes.returnNumber]).toEqual([0, 0, 0])
    expect([...read.attributes.numberOfReturns]).toEqual([0, 0, 0])
    const again = cloudToLas({ ...read, count: read.count })
    expect(records(again)).toEqual(records(first))
    expect(byReturn(again)).toEqual(byReturn(first))
  })

  it('single returns (every cloud websfm writes) are left out, and written as 1 of 1 again', () => {
    const first = cloudToLas(cloud())
    expect(first[227 + 14]).toBe(1 | (1 << 3))
    const read = parseLas(first)
    expect(read.attributes.returnNumber).toBeUndefined()
    expect(read.attributes.numberOfReturns).toBeUndefined()
    const again = cloudToLas({ ...read, count: read.count })
    expect(records(again)).toEqual(records(first))
    expect(byReturn(again)).toEqual([3, 0, 0, 0, 0])
  })

  it('mixed returns read back exactly, the leading single returns included', () => {
    const returnNumber = Uint8Array.from([1, 2, 0]),
      numberOfReturns = Uint8Array.from([1, 2, 3])
    const read = parseLas(cloudToLas(cloud({ returnNumber, numberOfReturns })))
    expect([...read.attributes.returnNumber]).toEqual([1, 2, 0])
    expect([...read.attributes.numberOfReturns]).toEqual([1, 2, 3])
  })
})

// The GeoKey directory a file's 34735 VLR holds, as [key, loc, count, value] rows.
function geoKeysOf(las) {
  const h = readLasHeader(las)
  const v = h.vlrs.find((r) => r.recordId === 34735)
  const dv = new DataView(v.data.buffer, v.data.byteOffset, v.data.byteLength)
  const n = dv.getUint16(6, true)
  return Array.from({ length: n }, (_, i) => [0, 1, 2, 3].map((j) => dv.getUint16(8 + i * 8 + j * 2, true)))
}

describe("the heights' datum and LAS 1.4", () => {
  const flat = {
    count: 3,
    pos: Float64Array.from(PTS.flatMap((p) => [p.x, p.y, p.z])),
    col: Uint8Array.from(PTS.flatMap((p) => p.color)),
    attributes: {
      classification: Uint8Array.of(2, 64, 200), // over 31: only formats 6-10 hold it
      scanAngle: Float32Array.of(-12.5, 0, 30.25),
    },
  }

  it('tags the vertical datum in the GeoKeys of a LAS 1.2 file', () => {
    const keys = geoKeysOf(cloudToLas(PTS, { crsCode: 32633, vertical: { datum: 'geoid:EGM2008', unit: 'm' } }))
    expect(keys).toContainEqual([4096, 0, 1, 3855]) // EGM2008 height
    expect(keys).toContainEqual([4099, 0, 1, 9001]) // metre
    // Unknown heights: no vertical key, as before.
    expect(geoKeysOf(cloudToLas(PTS, { crsCode: 32633 })).some((k) => k[0] === 4096)).toBe(false)
  })

  it('writes point format 7 with a WKT VLR, and reads back classes over 31 and fractional scan angles', () => {
    const wkt = 'COMPD_CS["WGS 84 / UTM zone 33N + EGM2008 height",PROJCS["x"],VERT_CS["EGM2008 height"]]'
    const las = joinParts(cloudToLasParts(flat, { crsCode: 32633, las14: true, wkt }))
    const h = readLasHeader(las)
    expect([h.versionMajor, h.versionMinor, h.format, h.recordLength]).toEqual([1, 4, 7, 36])
    const dv = new DataView(las.buffer, las.byteOffset)
    expect(dv.getUint16(6, true) & 16).toBe(16) // global encoding: CRS is WKT
    expect(h.vlrs.map((v) => v.recordId)).toEqual([2112]) // WKT only, no GeoKeys
    const text = new TextDecoder().decode(h.vlrs[0].data).replace(/\0+$/, '')
    expect(text).toBe(wkt)
    const back = parseLas(las)
    expect(Array.from(back.attributes.classification)).toEqual([2, 64, 200])
    expect(Array.from(back.attributes.scanAngle)).toEqual([-12.5, 0, 30.25].map((v) => expect.closeTo(v, 2)))
    expect(Array.from(back.col.slice(0, 3))).toEqual([10, 200, 30])
    expect(back.pos[0]).toBeCloseTo(500000.123, 3)
  })

  it('in a 1.2 file the class over 31 goes to extra bytes instead (what the 1.4 option avoids)', () => {
    const h = readLasHeader(joinParts(cloudToLasParts(flat, { crsCode: 32633 })))
    expect(h.format).toBe(2)
    expect(h.extraBytes.map((e) => e.name)).toContain('classification')
  })
})
