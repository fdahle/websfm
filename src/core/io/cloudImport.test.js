// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import {
  sniffCloudFormat,
  looksLikeXyzText,
  parseCloudFile,
  parseCloudSource,
  cloudStats,
  applyImportTransform,
} from './cloudImport.js'
import { blobSource } from '../../utils/blobParts.js'
import { cloudToPlyParts } from '../products/exporters.js'
import { cloudToLasParts } from './las.js'
import { cloudToXyzParts } from './cloudText.js'
import { joinParts } from './parts.js'

// The writers yield bounded parts (core/io/parts.js); these join them for small fixtures.
const cloudToPly = (...a) => joinParts(cloudToPlyParts(...a))
const cloudToLas = (...a) => joinParts(cloudToLasParts(...a))
const cloudToXyz = (...a) => joinParts(cloudToXyzParts(...a))

describe('sniffCloudFormat', () => {
  it('detects LAS/PLY by magic bytes regardless of name', () => {
    expect(sniffCloudFormat(new TextEncoder().encode('LASF'), 'foo.bin')).toBe('las')
    expect(sniffCloudFormat(new TextEncoder().encode('ply\n'), 'foo.dat')).toBe('ply')
  })
  it('falls back to the extension for text formats', () => {
    expect(sniffCloudFormat(new TextEncoder().encode('1 2 3'), 'a.xyz')).toBe('text')
    expect(sniffCloudFormat(new TextEncoder().encode('1 2 3'), 'a.pts')).toBe('text')
    expect(sniffCloudFormat(new TextEncoder().encode('1 2 3'), 'a.las')).toBe('las')
  })
  it('returns null for non-cloud files', () => {
    expect(sniffCloudFormat(new TextEncoder().encode('name,x,y'), 'gcps.csv')).toBeNull()
  })
})

describe('looksLikeXyzText', () => {
  it('accepts bare 3/6/7-column numeric tables', () => {
    expect(looksLikeXyzText('1 2 3\n4 5 6\n')).toBe(true)
    expect(looksLikeXyzText('1 2 3 10 20 30\n4 5 6 40 50 60\n')).toBe(true)
    expect(looksLikeXyzText('1,2,3\n4,5,6\n')).toBe(true)
  })
  it('rejects a 4-column table (ambiguous with numeric-name GCP/pose lists)', () => {
    expect(looksLikeXyzText('1 2 3 4\n5 6 7 8\n')).toBe(false)
  })
  it('rejects header rows and too-few rows', () => {
    expect(looksLikeXyzText('x y z\n1 2 3\n')).toBe(false)
    expect(looksLikeXyzText('1 2 3\n')).toBe(false)
  })
})

describe('parseCloudFile — dispatch', () => {
  const pts = [{ x: 1, y: 2, z: 3, color: [10, 20, 30] }]
  it('routes PLY / LAS / XYZ to the right parser', () => {
    expect(parseCloudFile(cloudToPly(pts), 'a.ply').count).toBe(1)
    expect(parseCloudFile(cloudToLas(pts), 'a.las').count).toBe(1)
    const xyz = new TextEncoder().encode(cloudToXyz(pts)).buffer
    expect(parseCloudFile(xyz, 'a.xyz').count).toBe(1)
  })
  it('throws on an unrecognized format', () => {
    expect(() => parseCloudFile(new TextEncoder().encode('name,x').buffer, 'g.csv')).toThrow(/Unrecognized/)
  })
})

describe('cloudStats', () => {
  it('reports bbox + attributes for a cloud', () => {
    const parsed = { count: 2, pos: Float64Array.from([0, 0, 0, 2, 4, 6]), col: new Uint8Array(6) }
    const s = cloudStats(parsed)
    expect(s.points).toBe(2)
    expect(s.faces).toBe(0)
    expect(s.hasColor).toBe(true)
    expect(s.bbox.max).toEqual([2, 4, 6])
  })
  it('reports vertices + faces for a mesh', () => {
    const parsed = {
      nVerts: 3,
      count: 1,
      pos: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      idx: Uint32Array.from([0, 1, 2]),
    }
    const s = cloudStats(parsed)
    expect(s.points).toBe(3)
    expect(s.faces).toBe(1)
  })
})

describe('applyImportTransform', () => {
  it('scales coordinates by unitScale', () => {
    const parsed = { count: 1, pos: Float64Array.from([1000, 2000, 3000]) }
    const out = applyImportTransform(parsed, { unitScale: 0.001 })
    expect([out.pos[0], out.pos[1], out.pos[2]]).toEqual([1, 2, 3])
  })
  it('rotates Y-up → Z-up preserving handedness: (x,y,z) → (x,−z,y)', () => {
    const parsed = { count: 1, pos: Float64Array.from([1, 2, 3]), nrm: Float32Array.from([0, 1, 0]) }
    const out = applyImportTransform(parsed, { swapYZ: true })
    expect([out.pos[0], out.pos[1], out.pos[2]]).toEqual([1, -3, 2])
    // A Y-up normal becomes Z-up (+0 to normalize the -0 the negation produces).
    expect([out.nrm[0] + 0, out.nrm[1] + 0, out.nrm[2] + 0]).toEqual([0, 0, 1])
  })
  it('subsamples a cloud but never a mesh', () => {
    const cloud = {
      count: 3,
      pos: Float64Array.from([0, 0, 0, 0.1, 0, 0, 0.2, 0, 0]),
      col: new Uint8Array(9).fill(100),
    }
    const outCloud = applyImportTransform(cloud, { subsampleCell: 1 })
    expect(outCloud.count).toBe(1)
    const mesh = {
      nVerts: 3,
      count: 1,
      pos: Float64Array.from([0, 0, 0, 0.1, 0, 0, 0.2, 0, 0]),
      idx: Uint32Array.from([0, 1, 2]),
    }
    const outMesh = applyImportTransform(mesh, { subsampleCell: 1 })
    expect(outMesh.nVerts).toBe(3) // untouched
  })
  it('keeps a subsample past one plane of positions where it was', async () => {
    // One buffer holds one point here: the two that are left come relative to a corner.
    vi.resetModules()
    vi.doMock('../bufferLimit.js', async (original) => ({ ...(await original()), MAX_FLOAT64_XYZ_POINTS: 1 }))
    try {
      const { applyImportTransform: apply } = await import('./cloudImport.js')
      const cloud = { count: 2, pos: Float64Array.from([500000.5, 7100000.5, 800.5, 500010.5, 7100000.5, 800.5]) }
      const out = apply(cloud, { subsampleCell: 1 })
      expect([...out.pos]).toEqual([...cloud.pos])
      expect(out.origin).toBeUndefined()
    } finally {
      vi.doUnmock('../bufferLimit.js')
      vi.resetModules()
    }
  })
  it('returns the input untouched with default settings', () => {
    const parsed = { count: 1, pos: Float64Array.from([1, 2, 3]) }
    expect(applyImportTransform(parsed, {})).toBe(parsed)
  })
})

describe('parseCloudSource — streaming dispatch', () => {
  const pts = [
    { x: 1, y: 2, z: 3, color: [10, 20, 30] },
    { x: 4, y: 5, z: 6, color: [1, 2, 3] },
  ]
  const plain = (r) => JSON.parse(JSON.stringify(r, (k, v) => (ArrayBuffer.isView(v) ? [v.constructor.name, ...v] : v)))
  const files = {
    'a.ply': cloudToPly(pts, { binary: false }),
    'b.ply': cloudToPly(pts),
    'c.las': cloudToLas(pts),
    'd.xyz': cloudToXyz(pts),
  }
  for (const [name, data] of Object.entries(files)) {
    it(`${name}: same result as parseCloudFile on the bytes`, async () => {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
      const src = blobSource(new Blob([bytes]), name)
      expect(plain(await parseCloudSource(src))).toEqual(plain(parseCloudFile(bytes, name)))
    })
  }
  it('rejects an unrecognized format', async () => {
    await expect(parseCloudSource(blobSource(new Blob(['name,x']), 'g.csv'))).rejects.toThrow(/Unrecognized/)
  })
})
