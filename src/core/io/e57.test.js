import { describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { cloudToE57Parts, createE57Writer, physicalOffset, e57CrsProblem } from './e57.js'
import { crc32cBitwise, join, readE57 } from '../../../tests/fixtures/e57Readback.js'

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

describe('createE57Writer', () => {
  // A writer fed in batches of uneven size (one empty), without the count up front.
  function streamed(batches, opts = {}) {
    const w = createE57Writer({ partBytes: 4096, ...opts })
    const body = []
    for (const b of batches) {
      const n = b.length / 3
      body.push(
        ...w.push(
          n,
          (i) => b[3 * i],
          (i) => b[3 * i + 1],
          (i) => b[3 * i + 2],
          opts.rgb ? b.map((v) => v & 255) : null,
        ),
      )
    }
    const { head, parts, count } = w.finish()
    return { file: join([head, ...body, ...parts]), count }
  }

  it('writes a file whose header is filled in at the end, the count not known before', () => {
    const batches = [],
      all = []
    for (const n of [5000, 0, 1, 3333, 2]) {
      const b = Array.from({ length: 3 * n }, (_, i) => all.length + i * 0.5 - 7)
      batches.push(b)
      all.push(...b)
    }
    const { file, count } = streamed(batches, { rgb: true })
    const n = all.length / 3
    expect(count).toBe(n)
    const e = readE57(file)
    expect(e.header.length).toBe(file.length)
    expect(e.recordCount).toBe(n)
    expect(Array.from(e.x)).toEqual(Array.from({ length: n }, (_, i) => all[3 * i]))
    expect(Array.from(e.z)).toEqual(Array.from({ length: n }, (_, i) => all[3 * i + 2]))
    expect(Array.from(e.rgb[1])).toEqual(Array.from({ length: n }, (_, i) => all[3 * i + 1] & 255))
    expect(Number(/<xMaximum type="Float">([^<]+)</.exec(e.xml)[1])).toBe(
      Math.max(...all.filter((_, i) => i % 3 === 0)),
    )
  })

  it('writes an empty cloud, and a small one held in its first part', () => {
    expect(readE57(streamed([]).file).recordCount).toBe(0)
    const e = readE57(streamed([[1, 2, 3]]).file)
    expect(Array.from(e.y)).toEqual([2])
  })

  it('refuses a count other than the one announced', () => {
    const w = createE57Writer({ count: 2 })
    w.push(
      1,
      () => 0,
      () => 0,
      () => 0,
    )
    expect(() => w.finish()).toThrow(/1 points written of the 2/)
  })
})

describe('e57CrsProblem', () => {
  it('takes a local frame or a CRS in metres, not degrees or feet', () => {
    expect(e57CrsProblem('')).toBeNull()
    expect(e57CrsProblem(null)).toBeNull()
    expect(e57CrsProblem('EPSG:32633')).toBeNull()
    expect(e57CrsProblem(25832)).toBeNull()
    expect(e57CrsProblem('EPSG:4326')).toBe('geographic')
    expect(e57CrsProblem(4326)).toBe('geographic')
    proj4.defs('TEST:E57FT', '+proj=tmerc +lat_0=0 +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=us-ft +no_defs')
    expect(e57CrsProblem('TEST:E57FT')).toBe('units')
  })
})
