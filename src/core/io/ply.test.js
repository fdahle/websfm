// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { parsePly, parsePlySource } from './ply.js'
import { blobSource, blobChunks } from '../../utils/blobParts.js'
import { cloudToPlyParts, meshToPlyParts } from '../products/exporters.js'
import { joinParts } from './parts.js'

// The writers yield bounded parts (core/io/parts.js); these join them for small fixtures.
const cloudToPly = (...a) => joinParts(cloudToPlyParts(...a))
const meshToPly = (...a) => joinParts(meshToPlyParts(...a))

describe('parsePly — self-consistency with our writers', () => {
  const sparse = [
    { x: 1.5, y: -2.25, z: 3.125, color: [10, 20, 30] },
    { x: 500000.5, y: 7100000.25, z: 812, color: [255, 0, 128] },
  ]

  it('round-trips a binary PLY cloud (cloudToPly → parsePly)', () => {
    const out = parsePly(cloudToPly(sparse, { binary: true }))
    expect(out.count).toBe(2)
    expect(out.pos[0]).toBeCloseTo(1.5, 4)
    expect(out.pos[3]).toBeCloseTo(500000.5, 1)
    expect([...out.col]).toEqual([10, 20, 30, 255, 0, 128])
    expect(out.idx).toBeUndefined()
  })

  it('round-trips an ASCII PLY cloud', () => {
    const out = parsePly(cloudToPly(sparse, { binary: false }))
    expect(out.count).toBe(2)
    expect(out.pos[1]).toBeCloseTo(-2.25, 5)
    expect([...out.col.slice(3)]).toEqual([255, 0, 128])
  })

  it('reads normals when present', () => {
    const flat = {
      count: 1,
      pos: Float32Array.from([1, 2, 3]),
      col: Uint8Array.from([9, 8, 7]),
      nrm: Float32Array.from([0, 0, 1]),
    }
    const out = parsePly(cloudToPly(flat, { binary: true }))
    expect(out.nrm).toBeInstanceOf(Float32Array)
    expect([...out.nrm]).toEqual([0, 0, 1])
  })

  it('round-trips a mesh with faces (meshToPly → parsePly)', () => {
    const mesh = {
      nVerts: 4,
      count: 2,
      pos: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
      idx: Uint32Array.from([0, 1, 2, 1, 3, 2]),
      col: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 128, 128, 128]),
    }
    const out = parsePly(meshToPly(mesh, { binary: true }))
    expect(out.nVerts).toBe(4)
    expect(out.count).toBe(2)
    expect([...out.idx]).toEqual([0, 1, 2, 1, 3, 2])
    expect([...out.col.slice(0, 3)]).toEqual([255, 0, 0])
  })

  it('round-trips an ASCII mesh with faces', () => {
    const mesh = {
      nVerts: 3,
      count: 1,
      pos: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      idx: Uint32Array.from([0, 1, 2]),
      col: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    }
    const out = parsePly(meshToPly(mesh, { binary: false }))
    expect(out.count).toBe(1)
    expect([...out.idx]).toEqual([0, 1, 2])
  })
})

describe('parsePly — spec edge cases', () => {
  it('skips unknown vertex properties via computed stride (binary)', () => {
    // element vertex with x,y,z (float) + an extra "quality" float + rgb (uchar).
    const header =
      'ply\nformat binary_little_endian 1.0\nelement vertex 1\n' +
      'property float x\nproperty float y\nproperty float z\n' +
      'property float quality\n' +
      'property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n'
    const hb = new TextEncoder().encode(header)
    const stride = 4 * 4 + 3 // 4 floats + 3 uchar
    const out = new Uint8Array(hb.length + stride)
    out.set(hb, 0)
    const dv = new DataView(out.buffer, hb.length)
    dv.setFloat32(0, 7, true)
    dv.setFloat32(4, 8, true)
    dv.setFloat32(8, 9, true)
    dv.setFloat32(12, 42.5, true) // quality — must be skipped
    out[hb.length + 16] = 100
    out[hb.length + 17] = 110
    out[hb.length + 18] = 120
    const parsed = parsePly(out)
    expect([parsed.pos[0], parsed.pos[1], parsed.pos[2]]).toEqual([7, 8, 9])
    expect([...parsed.col]).toEqual([100, 110, 120])
  })

  it('fans a quad face into two triangles (ascii)', () => {
    const text =
      'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\n' +
      'element face 1\nproperty list uchar int vertex_indices\nend_header\n' +
      '0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3\n'
    const out = parsePly(text)
    expect(out.count).toBe(2) // quad → 2 triangles
    expect([...out.idx]).toEqual([0, 1, 2, 0, 2, 3])
  })

  it('finds the vertex list wherever it stands among the face properties (ascii and binary)', () => {
    // A face with a flag before its indices and a texcoord list first, as some exporters write.
    const head = (format) =>
      `ply\nformat ${format} 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\n` +
      'element face 2\nproperty list uchar float texcoord\nproperty uchar flags\n' +
      'property list uchar int vertex_indices\nend_header\n'
    const ascii = parsePly(
      head('ascii') + '0 0 0\n1 0 0\n1 1 0\n0 1 0\n' + '6 0 0 1 0 1 1 7 3 0 1 2\n' + '0 7 4 0 1 2 3\n',
    )
    expect([...ascii.idx]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3])

    const hb = new TextEncoder().encode(head('binary_little_endian'))
    const faces = [
      [
        [0, 0, 1, 0, 1, 1],
        [0, 1, 2],
      ],
      [[], [0, 1, 2, 3]],
    ]
    const bytes = 4 * 12 + faces.reduce((n, [uv, ix]) => n + 1 + 4 * uv.length + 1 + 1 + 4 * ix.length, 0)
    const out = new Uint8Array(hb.length + bytes)
    out.set(hb)
    const dv = new DataView(out.buffer, hb.length)
    let p = 0
    for (const v of [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]) (dv.setFloat32(p, v, true), (p += 4))
    for (const [uv, ix] of faces) {
      dv.setUint8(p++, uv.length)
      for (const u of uv) (dv.setFloat32(p, u, true), (p += 4))
      dv.setUint8(p++, 7)
      dv.setUint8(p++, ix.length)
      for (const i of ix) (dv.setInt32(p, i, true), (p += 4))
    }
    expect([...parsePly(out).idx]).toEqual([0, 1, 2, 0, 1, 2, 0, 2, 3])
  })

  it('scales 16-bit colour (ushort, as PDAL writes it) to bytes', () => {
    const head = (props) =>
      'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\n' +
      props +
      'end_header\n'
    const wide = 'property ushort red\nproperty ushort green\nproperty ushort blue\n'
    expect([...parsePly(head(wide) + '0 0 0 65535 32896 0\n1 1 1 257 0 65535\n').col]).toEqual([255, 128, 0, 1, 0, 255])
    // 8-bit values in 16-bit fields (as LAS files may hold them) stay as they are.
    expect([...parsePly(head(wide) + '0 0 0 255 128 0\n1 1 1 1 0 255\n').col]).toEqual([255, 128, 0, 1, 0, 255])
    // Binary: the same through the binary reader.
    const bin = new TextEncoder().encode(head(wide).replace('ascii', 'binary_little_endian'))
    const body = new DataView(new ArrayBuffer(2 * 18))
    ;[
      [0, 0, 0, 65535, 32896, 0],
      [1, 1, 1, 257, 0, 65535],
    ].forEach((v, i) => {
      for (let a = 0; a < 3; a++) body.setFloat32(i * 18 + a * 4, v[a], true)
      for (let c = 0; c < 3; c++) body.setUint16(i * 18 + 12 + c * 2, v[3 + c], true)
    })
    const bytes = new Uint8Array(bin.length + 36)
    bytes.set(bin)
    bytes.set(new Uint8Array(body.buffer), bin.length)
    expect([...parsePly(bytes).col]).toEqual([255, 128, 0, 1, 0, 255])
  })

  it('rejects big-endian binary with a clear error', () => {
    const text =
      'ply\nformat binary_big_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n'
    expect(() => parsePly(new TextEncoder().encode(text + '\0\0\0\0\0\0\0\0\0\0\0\0'))).toThrow(/big-endian/)
  })

  it('rejects non-PLY bytes', () => {
    expect(() => parsePly(new TextEncoder().encode('LASF and some padding here for length'))).toThrow(/PLY/)
  })
})

describe('cloudToPly — point attributes', () => {
  const flat = {
    count: 3,
    pos: new Float64Array([0, 0, 0, 1, 2, 3, 4, 5, 6]),
    col: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    attributes: {
      distance: Float32Array.from([0.1, -2.5, NaN]),
      classification: Uint8Array.from([2, 6, 255]),
      gpsTime: Float64Array.from([1e9 + 0.123456789, 2, 3]),
      x: Int16Array.from([-1, 0, 1]), // would read back as a coordinate if not renamed
    },
  }

  it('declares one property per attribute in its own type', () => {
    const text = cloudToPly(flat, { binary: false })
    const header = text.slice(0, text.indexOf('end_header'))
    expect(header).toContain(
      'property uchar blue\nproperty float distance\nproperty uchar classification\n' +
        'property double gpsTime\nproperty short scalar_x\n',
    )
  })

  for (const binary of [true, false]) {
    it(`round-trips attributes through parsePly (${binary ? 'binary' : 'ascii'})`, () => {
      const out = parsePly(cloudToPly(flat, { binary }))
      expect(out.count).toBe(3)
      expect([...out.col]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
      expect(out.pos[3]).toBe(1)
      // Float32-exact (the ascii text reads back to the same float32), NaN kept.
      expect([...Float32Array.from(out.attributes.distance)]).toEqual([...flat.attributes.distance])
      expect([...out.attributes.classification]).toEqual([2, 6, 255])
      expect([...out.attributes.gpsTime]).toEqual([...flat.attributes.gpsTime])
      expect([...out.attributes.scalar_x]).toEqual([-1, 0, 1])
    })
  }

  it('attributes:false and colour off still give a readable file', () => {
    const out = parsePly(cloudToPly(flat, { attributes: false, color: false }))
    expect(Object.keys(out.attributes)).toEqual([])
    expect(out.col).toBeUndefined()
  })
})

describe('parsePlySource — the streaming reader', () => {
  // A Blob source whose body arrives in tiny chunks, so lines and UTF-8 split.
  const source = (bytes, chunkBytes = 5) => {
    const blob = new Blob([bytes])
    return { ...blobSource(blob, 'x.ply'), chunks: (start) => blobChunks(blob, { start, chunkBytes }) }
  }
  const plain = (r) => JSON.parse(JSON.stringify(r, (k, v) => (ArrayBuffer.isView(v) ? [v.constructor.name, ...v] : v)))
  const n = 500
  const flat = {
    count: n,
    pos: Float32Array.from({ length: n * 3 }, (_, i) => Math.sin(i) * 1000),
    col: Uint8Array.from({ length: n * 3 }, (_, i) => i % 256),
    nrm: Float32Array.from({ length: n * 3 }, (_, i) => Math.cos(i)),
    attributes: { distance: Float32Array.from({ length: n }, (_, i) => i / 7) },
  }
  const mesh = {
    nVerts: 4,
    count: 2,
    pos: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
    idx: Uint32Array.from([0, 1, 2, 1, 3, 2]),
  }
  const inputs = {
    'ascii cloud': cloudToPly(flat, { binary: false }),
    'binary cloud': cloudToPly(flat, { binary: true }),
    'ascii mesh': meshToPly(mesh, { binary: false }),
    'binary mesh': meshToPly(mesh, { binary: true }),
    'CRLF, comments, skipped element, quad':
      'ply\r\nformat ascii 1.0\r\nelement vertex 4\r\nproperty float x\r\nproperty float y\r\nproperty float z\r\n' +
      'element junk 2\r\nproperty int a\r\nelement face 1\r\nproperty list uchar int vertex_indices\r\nend_header\r\n' +
      '0 0 0\r\n1 0 0\r\n\r\ncomment mid\r\n1 1 0\r\n0 1 0\r\n7\r\n8\r\n4 0 1 2 3\r\n',
  }
  for (const [name, input] of Object.entries(inputs)) {
    it(`${name}: identical to parsePly`, async () => {
      const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
      expect(plain(await parsePlySource(source(bytes)))).toEqual(plain(parsePly(bytes)))
    })
  }

  it('throws on an ASCII body that ends inside the vertex list', async () => {
    const text =
      'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n1 2 3\n'
    await expect(parsePlySource(source(new TextEncoder().encode(text)))).rejects.toThrow(/truncated/)
    expect(() => parsePly(text)).toThrow(/truncated/)
  })
})

// NaN coordinates mark a missed return in the clouds PCL and depth cameras write.
describe('points without valid coordinates', () => {
  const header = (n, faces) =>
    `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\n` +
    'property uchar red\nproperty uchar green\nproperty uchar blue\nproperty float quality\n' +
    `${faces ? `element face ${faces}\nproperty list uchar int vertex_indices\n` : ''}end_header\n`
  const rows =
    '1 2 3 10 11 12 0.1\nnan nan nan 0 0 0 0\n4 5 6 20 21 22 0.2\n7 inf 9 0 0 0 0\n7 8 9 30 31 32 0.3\n0 1 0 1 1 1 1\n'

  it('are left out with their colour and attributes, and counted in the log', () => {
    const lines = []
    const out = parsePly(header(6) + rows, { onLog: (m, level) => lines.push([level, m]) })
    expect(out.count).toBe(4)
    expect([...out.pos]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 0])
    expect([...out.col.slice(0, 9)]).toEqual([10, 11, 12, 20, 21, 22, 30, 31, 32])
    expect([...out.attributes.quality]).toEqual([0.1, 0.2, 0.3, 1])
    expect(lines[0]).toEqual(['warn', 'PLY: left out 2 points of 6 without valid coordinates'])
  })

  it('take their triangles with them, and the others keep their corners', () => {
    const out = parsePly(header(6, 3) + rows + '3 0 1 2\n3 0 2 4\n3 2 4 5\n')
    expect(out.nVerts).toBe(4)
    expect(out.count).toBe(2)
    const corner = (k) => [...out.pos.slice(out.idx[k] * 3, out.idx[k] * 3 + 3)]
    expect([0, 1, 2, 3, 4, 5].map(corner)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
      [4, 5, 6],
      [7, 8, 9],
      [0, 1, 0],
    ])
  })

  it('a file of nothing else is refused', () => {
    expect(() => parsePly(header(1) + 'nan nan nan 0 0 0 0\n')).toThrow(/no point has valid coordinates/)
  })
})
