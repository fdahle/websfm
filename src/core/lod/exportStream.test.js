// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { buildLod } from './build.js'
import { openLodReader } from './reader.js'
import { lodToLas, lodToText, lodToE57, lasPlanFor, newTally } from './exportStream.js'
import { readE57 } from '../../../tests/fixtures/e57Readback.js'
import { applySimilarity } from '../products/georef.js'
import { parseLas, readLasHeader } from '../io/las.js'
import { parseLaz } from '../io/laz.js'
import initLaz from '../../wasm/lazcodec/lazcodec.js'
import { makeLazCodec } from '../../workers/ops/laz.js'

async function lodOf({ n, classMax = 6, gps = false }) {
  const pos = new Float64Array(3 * n),
    col = new Uint8Array(3 * n)
  const attrs = {
    intensity: new Uint16Array(n),
    classification: new Uint8Array(n),
    returnNumber: new Uint8Array(n),
    numberOfReturns: new Uint8Array(n),
    ...(gps ? { gpsTime: new Float64Array(n), pointSourceId: new Uint16Array(n) } : {}),
  }
  for (let i = 0; i < n; i++) {
    if (gps) {
      attrs.gpsTime[i] = 3.5e8 + i * 0.001 // adjusted standard GPS time
      attrs.pointSourceId[i] = 7
    }
    pos[3 * i] = 650000 + (i % 400) * 0.25
    pos[3 * i + 1] = 5100000 + Math.floor(i / 400) * 0.25
    pos[3 * i + 2] = 300 + (i % 9) * 0.01
    col[3 * i] = i & 255
    col[3 * i + 1] = (i >> 8) & 255
    col[3 * i + 2] = 9
    attrs.intensity[i] = i & 0xffff
    attrs.classification[i] = i % (classMax + 1)
    attrs.returnNumber[i] = 1 + (i % 2)
    attrs.numberOfReturns[i] = 2
  }
  const files = new Map(),
    data = []
  let size = 0
  const tmp = {
    async append(name, u8) {
      ;(files.get(name) ?? files.set(name, []).get(name)).push(u8)
    },
    async size(name) {
      return (files.get(name) ?? []).reduce((a, b) => a + b.length, 0)
    },
    async read(name, offset, length) {
      let o = 0
      for (const b of files.get(name)) {
        if (offset < o + b.length) return b.subarray(offset - o, offset - o + length)
        o += b.length
      }
      return new Uint8Array(0)
    },
    async remove(name) {
      files.delete(name)
    },
  }
  const out = {
    async write(u8) {
      const at = size
      data.push(u8)
      size += u8.length
      return at
    },
  }
  const res = await buildLod(
    {
      count: n,
      bounds: { min: [650000, 5100000, 300], max: [650100, 5100000 + (n / 400) * 0.25, 300.1] },
      colour: true,
      attributes: Object.entries(attrs).map(([name, a]) => ({
        name,
        type: a instanceof Float64Array ? 'float64' : a instanceof Uint16Array ? 'uint16' : 'uint8',
      })),
      async *batches() {
        yield { count: n, pos, col, attributes: attrs }
      },
    },
    tmp,
    out,
    { leafMax: 3000, layout: { offset: [650000, 5100000, 0], scale: [0.01, 0.01, 0.01] } },
  )
  const { hierarchy, ...lod } = res
  return {
    lod,
    reader: await openLodReader(lod, { data: new Blob(data), hierarchy: new Blob([hierarchy]) }),
    pos,
    col,
    attrs,
  }
}

// A writer's parts gathered, with what it hands back for the front (and the back).
async function textFile(reader, lod, opts) {
  const w = lodToText(reader, lod, opts)
  const parts = []
  for await (const p of w.parts) parts.push(p)
  const head = w.header()
  return head == null ? parts : [head, ...parts]
}

const key = (x, y, z) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`

describe('streamed cloud export', () => {
  it('writes a LAS that reads back to the same points, attributes and quantisation', async () => {
    const n = 40_000
    const { lod, reader, pos, col, attrs } = await lodOf({ n })
    const las = lodToLas(reader, lod)
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const bytes = new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer())
    const back = parseLas(bytes)
    expect(back.count).toBe(n)
    const want = new Map()
    for (let i = 0; i < n; i++) want.set(key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]), i)
    let matched = 0
    for (let k = 0; k < n; k++) {
      const i = want.get(key(back.pos[3 * k], back.pos[3 * k + 1], back.pos[3 * k + 2]))
      if (i == null) continue
      if (
        back.attributes.classification[k] === attrs.classification[i] &&
        back.attributes.intensity[k] === attrs.intensity[i] &&
        back.col[3 * k] === col[3 * i] &&
        back.attributes.returnNumber[k] === attrs.returnNumber[i]
      )
        matched++
    }
    expect(matched).toBe(n)
    const dv = new DataView(bytes.buffer)
    expect(dv.getFloat64(131, true)).toBe(0.01) // the octree's own scale
    expect(dv.getUint32(111, true) + dv.getUint32(115, true)).toBe(n) // points by return
  })

  it('places every point by a georeference and names the project CRS', async () => {
    // A quarter turn, ×2 and a CRS-sized shift: what a dense cloud's georeference does.
    const n = 12_000
    const { lod, reader, pos } = await lodOf({ n })
    const sim = {
      scale: 2,
      R: [
        [0, -1, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      t: [-9_700_000, 1_500_000, 40],
    }
    const las = lodToLas(reader, lod, { sim, crsCode: 6341 })
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const bytes = new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer())
    const back = parseLas(bytes)
    expect(back.count).toBe(n)
    // Every placed point is in the file, to the file's quantisation (≤ 0.1 mm here).
    const want = new Set()
    for (let i = 0; i < n; i++) {
      const q = applySimilarity(sim, [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]])
      want.add(key(q[0], q[1], q[2]))
    }
    let found = 0
    for (let k = 0; k < n; k++) if (want.has(key(back.pos[3 * k], back.pos[3 * k + 1], back.pos[3 * k + 2]))) found++
    expect(found).toBe(n)
    // The header's box is the points' own extent.
    const dv = new DataView(bytes.buffer)
    const [maxX, minX, maxY, minY] = [179, 187, 195, 203].map((o) => dv.getFloat64(o, true))
    let lo = [Infinity, Infinity],
      hi = [-Infinity, -Infinity]
    for (let k = 0; k < n; k++)
      for (let a = 0; a < 2; a++) {
        lo[a] = Math.min(lo[a], back.pos[3 * k + a])
        hi[a] = Math.max(hi[a], back.pos[3 * k + a])
      }
    expect(minX).toBeCloseTo(lo[0], 3)
    expect(maxX).toBeCloseTo(hi[0], 3)
    expect(minY).toBeCloseTo(lo[1], 3)
    expect(maxY).toBeCloseTo(hi[1], 3)
    // A GeoKey directory naming EPSG:6341 (ProjectedCSTypeGeoKey 3072).
    let geoKey = false
    for (let o = 0; o + 8 <= dv.getUint32(96, true); o++)
      if (dv.getUint16(o, true) === 3072 && dv.getUint16(o + 6, true) === 6341) geoKey = true
    expect(geoKey).toBe(true)
  })

  it('puts a class over 31 into extra bytes rather than clamping it', async () => {
    const { lod, reader } = await lodOf({ n: 3000, classMax: 40 })
    expect(lasPlanFor(lod).extra.map((e) => e.name)).toEqual(['classification'])
    const las = lodToLas(reader, lod)
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const back = parseLas(new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer()))
    expect(Math.max(...back.attributes.classification)).toBe(40)
  })

  it('writes LAS 1.4 point format 7 from the octree, the class over 31 in its own field and the CRS as WKT', async () => {
    const { lod, reader } = await lodOf({ n: 3000, classMax: 40 })
    const sim = {
      scale: 1,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    }
    const las = lodToLas(reader, lod, { sim, crsCode: 32633, las14: true, wkt: 'PROJCS["WGS 84 / UTM zone 33N"]' })
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const bytes = new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer())
    const h = readLasHeader(bytes)
    expect([h.versionMinor, h.format, h.recordLength]).toEqual([4, 7, 36])
    expect(h.extraBytes).toEqual([])
    expect(h.vlrs.map((v) => v.recordId)).toEqual([2112])
    const back = parseLas(bytes)
    expect(back.count).toBe(3000)
    expect(Math.max(...back.attributes.classification)).toBe(40)
  })

  it('keeps that extra-bytes class in a LAZ too', async () => {
    await initLaz({
      module_or_path: await readFile(fileURLToPath(new URL('../../wasm/lazcodec/lazcodec_bg.wasm', import.meta.url))),
    })
    const codec = makeLazCodec()
    const { lod, reader } = await lodOf({ n: 3000, classMax: 40 })
    const compressor = codec.createCompressor(2, lasPlanFor(lod).recordLength)
    const laz = lodToLas(reader, lod, { compressor })
    expect(laz.dropped).toEqual([])
    const parts = []
    for await (const p of laz.parts) parts.push(p)
    const { header, first, tail } = laz.lazEnds()
    const back = parseLaz(new Uint8Array(await new Blob([header, first, ...parts, tail]).arrayBuffer()), {
      decompress: codec.decompress,
    })
    expect(back.count).toBe(3000)
    expect(Math.max(...back.attributes.classification)).toBe(40)
  })

  it('writes GPS time and the other standard fields natively, as point format 3, LAS and LAZ', async () => {
    // As the in-memory writer does: not format 2 with the time in extra bytes.
    const { lod, reader } = await lodOf({ n: 3000, gps: true })
    const plan = lasPlanFor(lod)
    expect(plan.format).toBe(3)
    expect(plan.extra).toEqual([])
    const las = lodToLas(reader, lod)
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const bytes = new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer())
    expect(bytes[104]).toBe(3) // point data format
    expect(new DataView(bytes.buffer).getUint16(6, true) & 1).toBe(1) // standard GPS time
    const back = parseLas(bytes)
    const times = [...back.attributes.gpsTime].sort((a, b) => a - b)
    expect(times[0]).toBeCloseTo(3.5e8, 6)
    expect(times.at(-1)).toBeCloseTo(3.5e8 + 2.999, 6)
    expect(back.attributes.pointSourceId[0]).toBe(7)

    await initLaz({
      module_or_path: await readFile(fileURLToPath(new URL('../../wasm/lazcodec/lazcodec_bg.wasm', import.meta.url))),
    })
    const codec = makeLazCodec()
    const laz = lodToLas(reader, lod, { compressor: codec.createCompressor(plan.format, plan.recordLength) })
    const lparts = []
    for await (const p of laz.parts) lparts.push(p)
    const { header, first, tail } = laz.lazEnds()
    const lback = parseLaz(new Uint8Array(await new Blob([header, first, ...lparts, tail]).arrayBuffer()), {
      decompress: codec.decompress,
    })
    expect(lback.count).toBe(3000)
    expect([...lback.attributes.gpsTime].sort((a, b) => a - b)[0]).toBeCloseTo(3.5e8, 6)
  })

  it('writes one PLY header for the whole cloud, and XYZ lines', async () => {
    const n = 20_000
    const { lod, reader } = await lodOf({ n })
    const blob = new Blob(await textFile(reader, lod, { format: 'ply' }))
    const text = new TextDecoder().decode(new Uint8Array(await blob.slice(0, 600).arrayBuffer()))
    expect(text.match(/element vertex (\d+)/g)).toEqual([`element vertex ${n}`])
    const headerBytes = text.indexOf('end_header\n') + 'end_header\n'.length
    // UTM-sized positions: doubles, so they read back to the millimetre.
    expect(text).toContain('property double x')
    const stride = 24 + 3 + 2 + 1 + 1 + 1
    expect(blob.size - headerBytes).toBe(n * stride)
    const { parsePly } = await import('../io/ply.js')
    const back = parsePly(new Uint8Array(await blob.arrayBuffer()))
    const seen = new Set()
    for (let i = 0; i < n; i++) {
      // The writer reorders by node; each written position is one of the input grid's.
      const gx = (back.pos[3 * i] - 650000) / 0.25,
        gy = (back.pos[3 * i + 1] - 5100000) / 0.25
      expect(Math.abs(gx - Math.round(gx))).toBeLessThan(0.004)
      expect(Math.abs(gy - Math.round(gy))).toBeLessThan(0.004)
      seen.add(Math.round(gy) * 400 + Math.round(gx))
    }
    expect(seen.size).toBe(n)
    const xyz = await textFile(reader, lod, { format: 'xyz' })
    expect(xyz.join('').trim().split('\n').length).toBe(n)
    const ascii = await textFile(reader, lod, { format: 'ply-ascii' })
    const lines = ascii.join('').split('\n')
    expect(lines.filter((l) => l.startsWith('element vertex'))).toEqual([`element vertex ${n}`])
    expect(lines.filter((l) => l === 'end_header')).toHaveLength(1)
    const body = lines.slice(lines.indexOf('end_header') + 1).filter(Boolean)
    expect(body).toHaveLength(n)
    expect(body[0].split(' ')).toHaveLength(3 + 3 + 4)
  })

  // Classes 2 and 5 left out, and a Region holding the grid's first 100 columns (x up
  // to 650,025) of every row: the points to expect, found here from the input.
  const filter = { excludeClasses: [2, 5], region: { min: [649990, 5099990, 0], max: [650024.9, 5200000, 1000] } }
  function expected(n, pos, attrs) {
    const keys = new Set()
    let byClass = 0,
      byRegion = 0
    for (let i = 0; i < n; i++) {
      if (attrs.classification[i] === 2 || attrs.classification[i] === 5) byClass++
      else if (pos[3 * i] > 650024.9) byRegion++
      else keys.add(key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]))
    }
    return { keys, byClass, byRegion }
  }

  it('writes only the points the Points filters keep, LAS header and tally to match', async () => {
    const n = 40_000
    const { lod, reader, pos, attrs } = await lodOf({ n })
    const want = expected(n, pos, attrs)
    const tally = newTally()
    const las = lodToLas(reader, lod, { filter, tally })
    const parts = []
    for await (const p of las.parts) parts.push(p)
    const bytes = new Uint8Array(await new Blob([las.header(), ...parts]).arrayBuffer())
    const back = parseLas(bytes)
    expect(back.count).toBe(want.keys.size)
    expect(las.written()).toBe(want.keys.size)
    const got = new Set()
    for (let k = 0; k < back.count; k++) got.add(key(back.pos[3 * k], back.pos[3 * k + 1], back.pos[3 * k + 2]))
    expect(got).toEqual(want.keys)
    expect(tally).toEqual({ read: n, byClass: want.byClass, byRegion: want.byRegion })
    const dv = new DataView(bytes.buffer)
    expect(dv.getUint32(111, true) + dv.getUint32(115, true)).toBe(want.keys.size) // points by return
  })

  it('gives PLY the filtered count in its one header', async () => {
    const n = 20_000
    const { lod, reader, pos, attrs } = await lodOf({ n })
    const want = expected(n, pos, attrs)
    const text = (await textFile(reader, lod, { format: 'ply-ascii', filter })).join('')
    const lines = text.split('\n')
    expect(lines.filter((l) => l.startsWith('element vertex'))).toEqual([`element vertex ${want.keys.size}`])
    expect(lines.slice(lines.indexOf('end_header') + 1).filter(Boolean)).toHaveLength(want.keys.size)
  })

  it('writes an E57 node by node, filtered and placed by a georeference', async () => {
    const n = 30_000
    const { lod, reader, pos, col, attrs } = await lodOf({ n })
    const sim = {
      scale: 1,
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [-650000, -5100000, 7],
    }
    const want = expected(n, pos, attrs)
    const e57 = lodToE57(reader, lod, { filter, sim, name: 'site', crsWkt: 'LOCAL_CS["x"]' })
    const parts = []
    for await (const p of e57.parts) parts.push(p)
    const { head, tail } = e57.ends()
    const file = new Uint8Array(await new Blob([head, ...parts, ...tail]).arrayBuffer())
    const e = readE57(file)
    expect(e.header.length).toBe(file.length)
    expect(e.recordCount).toBe(want.keys.size)
    const byKey = new Map()
    for (let i = 0; i < n; i++) byKey.set(key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]), i)
    const got = new Set()
    let colours = 0
    for (let k = 0; k < e.recordCount; k++) {
      // Back to the input's frame: the octree's quantisation is 1 cm.
      const g = key(e.x[k] + 650000, e.y[k] + 5100000, e.z[k] - 7)
      got.add(g)
      const i = byKey.get(g)
      if (i != null && e.rgb[0][k] === col[3 * i] && e.rgb[1][k] === col[3 * i + 1]) colours++
    }
    expect(got).toEqual(want.keys)
    expect(colours).toBe(want.keys.size)
    expect(e.xml).toContain('LOCAL_CS["x"]')
  })
})
