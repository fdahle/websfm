// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  buildCloudStyle,
  styleFields,
  scalarRange,
  sharedElevationRange,
  groupCloudLegends,
  demPointClasses,
  demClassesLabel,
  lasClassName,
  lasClassMessage,
} from './cloudStyle.js'
import { render } from '../i18n/index.js'
import { viewerClipping } from './viewerClipping.js'
import { cropCloud, mergeClouds, voxelDownsample } from './cloudEdit.js'
import { serializeCloud, deserializeCloud } from '../../stores/reconstruction/cloudSerde.js'

function cloud() {
  return {
    id: 'a',
    kind: 'dense',
    name: 'Survey',
    cameras: new Map(),
    imported: true,
    count: 3,
    pos: new Float64Array([500000, 7000000, 10, 500000.01, 7000000, 20, 500005, 7000000, 30]),
    col: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]),
    attributes: {
      classification: new Uint8Array([2, 6, 2]),
      intensity: new Uint16Array([0, 32768, 65535]),
      gpsTime: new Float64Array([123456789.125, 123456789.25, 123456789.5]),
    },
  }
}
describe('cloud symbology and attributes', () => {
  it('hides classes with a draw index and leaves source coordinates, RGB and fields intact', () => {
    const c = cloud(),
      original = structuredClone(c)
    const out = buildCloudStyle(c, {
      field: 'attribute:classification',
      classes: { 6: { visible: false }, 2: { colour: '#123456' } },
    })
    expect([...out.indices]).toEqual([0, 2])
    expect([...out.colors.slice(0, 3)]).toEqual([18, 52, 86])
    expect(out.legend.entries.map((e) => [e.value, e.count])).toEqual([
      [2, 2],
      [6, 1],
    ])
    expect(c).toEqual(original)
  })
  it('styles scalar values with a shared manual range and handles missing values', () => {
    const c = cloud()
    const out = buildCloudStyle(c, { field: 'elevation', ramp: 'gray', range: 'manual', min: 0, max: 40 })
    expect([...out.colors]).toEqual([64, 64, 64, 128, 128, 128, 191, 191, 191])
    expect(out.legend.min).toBe(0)
    c.attributes.gpsTime[1] = NaN
    expect(scalarRange(c, 'attribute:gpsTime')).toEqual({ min: 123456789.125, max: 123456789.5 })
    expect([...buildCloudStyle(c, { field: 'attribute:gpsTime' }).colors.slice(3, 6)]).toEqual([160, 160, 160])
    expect(styleFields(c).some((f) => f.value === 'attribute:nir')).toBe(false)
  })
  it('round-trips typed attributes, class styling and visibility through the project representation', () => {
    const c = {
      ...cloud(),
      visible: false,
      style: { field: 'attribute:classification', classes: { 6: { visible: false } } },
    }
    const packed = serializeCloud(c)
    const out = deserializeCloud(structuredClone(packed), () => 'new')
    expect(out.attributes.intensity).toBeInstanceOf(Uint16Array)
    expect(out.attributes.gpsTime).toBeInstanceOf(Float64Array)
    expect(out.attributes).toEqual(c.attributes)
    expect(out.visible).toBe(false)
    expect(out.style).toEqual(c.style)
    expect([...out.pos]).toEqual([...c.pos])
    const broken = { ...packed, buffers: { ...packed.buffers, attributes: new ArrayBuffer(1) } }
    // A damaged attribute sidecar drops the attributes, not the cloud (nor the restore).
    const degraded = deserializeCloud(broken, () => 'new')
    expect(degraded.attributes).toBeUndefined()
    expect(degraded.attributeError).toMatch(/attribute/)
    expect([...degraded.pos]).toEqual([...c.pos])
  })
  it('retains corresponding attributes through crop, merge and representative subsampling', () => {
    const c = cloud()
    const cropped = cropCloud(c, { min: [0, 0, 15], max: [1e8, 1e8, 25] })
    expect([...cropped.attributes.classification]).toEqual([6])
    expect([...cropped.attributes.gpsTime]).toEqual([123456789.25])
    const merged = mergeClouds([c, cropped])
    expect([...merged.attributes.intensity]).toEqual([0, 32768, 65535, 32768])
    const sampled = voxelDownsample(c, { cell: 100 })
    expect(sampled.count).toBe(1)
    expect([...sampled.attributes.classification]).toEqual([2])
    expect([...sampled.pos]).toEqual([...c.pos.slice(0, 3)])
  })
})
describe('viewer clipping', () => {
  it('moves the near plane closer when zooming into a large survey and permits a manual override', () => {
    const distant = viewerClipping(10000, 10000)
    const close = viewerClipping(10000, 0.01)
    expect(close.near).toBeLessThan(0.00001)
    expect(close.near).toBeGreaterThan(0)
    expect(close.near).toBeLessThan(distant.near)
    expect(viewerClipping(10000, 0.01, 0.002).near).toBe(0.002)
    const far = viewerClipping(1, 1000000)
    expect(far.far).toBeGreaterThan(1000000)
  })
})

describe('shared scales and concise legends', () => {
  it('maps the same elevation to the same colour across files, retaining hidden clouds in the scale', () => {
    const a = { ...cloud(), style: { field: 'elevation' } }
    const b = {
      ...cloud(),
      id: 'b',
      visible: false,
      style: { field: 'elevation' },
      pos: new Float64Array([0, 0, 30, 0, 0, 40, 0, 0, 50]),
    }
    const range = sharedElevationRange([a, b])
    expect(range).toEqual({ min: 10, max: 50 })
    const va = buildCloudStyle(a, undefined, { elevationRange: range })
    const vb = buildCloudStyle(b, undefined, { elevationRange: range })
    expect([...va.colors.slice(6, 9)]).toEqual([...vb.colors.slice(0, 3)])
    expect(
      groupCloudLegends([
        { id: 'a', name: 'A', legend: va.legend },
        { id: 'b', name: 'B', legend: vb.legend },
      ]),
    ).toMatchObject([{ names: ['A', 'B'], legend: { min: 10, max: 50, ramp: 'viridis' } }])
    b.style.range = 'local'
    expect(sharedElevationRange([a, b])).toEqual({ min: 10, max: 30 })
    expect(buildCloudStyle(b, undefined, { elevationRange: range }).legend.min).toBe(30)
    b.style = { field: 'elevation', range: 'manual', min: -100, max: 100 }
    expect(buildCloudStyle(b, undefined, { elevationRange: range }).legend.min).toBe(-100)
  })

  it('omits RGB and invisible encodings, and keeps differing ramps or ranges separate', () => {
    const c = cloud()
    const layer = (id, style) => ({ id, name: id, legend: buildCloudStyle(c, style).legend })
    const groups = groupCloudLegends([
      layer('rgb', { field: 'rgb' }),
      layer('transparent', { field: 'elevation', opacity: 0 }),
      layer('hidden classes', {
        field: 'attribute:classification',
        classes: { 2: { visible: false }, 6: { visible: false } },
      }),
      layer('A', { field: 'elevation' }),
      layer('B', { field: 'elevation', ramp: 'gray' }),
      layer('C', { field: 'elevation', range: 'manual', min: 0, max: 100 }),
    ])
    expect(groups.map((g) => g.names)).toEqual([['A'], ['B'], ['C']])
  })

  it('combines class legends with matching colours but separates conflicting class colours', () => {
    const c = cloud()
    const layers = [
      {
        id: 'a',
        name: 'A',
        legend: buildCloudStyle(c, { field: 'attribute:classification', classes: { 6: { visible: false } } }).legend,
      },
      { id: 'b', name: 'B', legend: buildCloudStyle(c, { field: 'attribute:classification' }).legend },
      {
        id: 'c',
        name: 'C',
        legend: buildCloudStyle(c, { field: 'attribute:classification', classes: { 2: { colour: '#ffffff' } } }).legend,
      },
    ]
    const original = structuredClone(layers)
    const groups = groupCloudLegends(layers)
    expect(groups.map((g) => g.names)).toEqual([['A', 'B'], ['C']])
    expect(groups[0].legend.entries.map((e) => e.value)).toEqual([2, 6])
    // The names are messages, shown in the user's language.
    expect(groups[0].legend.entries.map((e) => render(e.label))).toEqual(['Ground', 'Building'])
    expect(render(groups[0].legend.label)).toBe('Classification')
    expect(render(lasClassMessage(99))).toBe('Class 99')
    expect(render(lasClassMessage(5), 'de')).toBe('Hohe Vegetation')
    expect(layers).toEqual(original)
  })
})

describe('texture style', () => {
  const textured = {
    id: 't',
    kind: 'mesh',
    nVerts: 3,
    count: 1,
    pos: new Float32Array(9),
    idx: Uint32Array.of(0, 1, 2),
    col: new Uint8Array(9),
    uv: new Float32Array(6),
    texture: { data: new Uint8Array(1), pages: [{ width: 1, height: 1 }], groups: [] },
  }
  it('offers Texture first and uses it by default on a textured mesh', () => {
    expect(styleFields(textured)[0].value).toBe('texture')
    const v = buildCloudStyle(textured)
    expect(v.style.field).toBe('texture')
    expect(v.texture).toBe(true)
    expect(v.colors).toBeNull()
    // The vertex colours stay one choice away.
    expect(buildCloudStyle(textured, { field: 'rgb' }).colors).toBe(textured.col)
  })
  it('is not offered without a texture', () => {
    expect(styleFields({ ...textured, texture: null }).some((f) => f.value === 'texture')).toBe(false)
  })
})

describe('normal direction and triangles', () => {
  // Two triangles: one facing +Z, one facing +X (a fold along the y axis), no shared vertex.
  const mesh = () => ({
    id: 'm',
    kind: 'mesh',
    nVerts: 6,
    count: 2,
    pos: Float64Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1),
    idx: Uint32Array.of(0, 1, 2, 3, 4, 5),
  })

  it('colours a mesh by the way each vertex faces: +X red, +Z blue', () => {
    expect(styleFields(mesh()).map((f) => f.value)).toContain('normal')
    const { colors, legend } = buildCloudStyle(mesh(), { field: 'normal' })
    expect([...colors.slice(0, 3)]).toEqual([128, 128, 255]) // +Z
    expect([...colors.slice(9, 12)]).toEqual([255, 128, 128]) // +X
    // No ramp to explain: no legend group.
    expect(groupCloudLegends([{ id: 'm', name: 'Mesh', legend }])).toEqual([])
  })

  it('colours a cloud by its own normals, and offers none without them', () => {
    const c = { ...cloud(), nrm: Float32Array.of(0, -1, 0, 0, 0, 1, 1, 0, 0) }
    expect([...buildCloudStyle(c, { field: 'normal' }).colors.slice(0, 3)]).toEqual([128, 0, 128])
    expect(styleFields(cloud()).map((f) => f.value)).not.toContain('normal')
  })

  it('draws triangles on a mesh only, when asked', () => {
    expect(buildCloudStyle(mesh(), { field: 'single', wireframe: true }).style.wireframe).toBe(true)
    expect(buildCloudStyle(mesh(), { field: 'single' }).style.wireframe).toBe(false)
    expect(buildCloudStyle(cloud(), { field: 'single', wireframe: true }).style.wireframe).toBe(false)
  })
})

describe('demPointClasses', () => {
  it('turns Build DEM ▸ Points into the classes it reads', () => {
    expect(demPointClasses({ points: 'all' })).toBe(null)
    expect(demPointClasses({ points: 'ground' })).toEqual([2])
    expect(demPointClasses({ points: 'classes', classes: [6, 5] })).toEqual([5, 6])
    expect(lasClassName(5)).toBe('High vegetation')
    expect(lasClassName(99)).toBe('Class 99')
    expect(demClassesLabel([5])).toBe('high vegetation')
    expect(demClassesLabel([2, 6, 5])).toBe('ground, building and high vegetation')
  })
})

describe('tie point measures', () => {
  const sparse = (tieMetrics) => ({
    id: 's',
    kind: 'sparse',
    cameras: new Map([['a', {}]]),
    points: { length: 101, pos: new Float64Array(303), forEachPixel() {} },
    count: 101,
    ...(tieMetrics ? { tieMetrics } : {}),
  })
  const error = Float32Array.from({ length: 101 }, (_, i) => i / 10)
  error[100] = Infinity // behind a camera

  it('are offered for a sparse model only', () => {
    const fields = (c) => styleFields(c).map((f) => f.value)
    expect(fields(sparse())).toEqual(expect.arrayContaining(['tie:error', 'tie:track', 'tie:angle']))
    expect(fields(cloud()).some((f) => f.startsWith('tie:'))).toBe(false)
  })

  it('range from 0 px to the 98th percentile, so a few wild points keep the rest apart', () => {
    const range = scalarRange(sparse({ error }), 'tie:error')
    expect(range.min).toBe(0)
    // 100 finite values 0 … 9.9: the nearest-rank 98th percentile is the 98th, 9.7.
    expect(range.max).toBeCloseTo(9.7, 5)
  })

  it('draw grey until the measures are there', () => {
    const out = buildCloudStyle(sparse(), { field: 'tie:error' })
    expect([...out.colors.slice(0, 3)]).toEqual([160, 160, 160])
    const lit = buildCloudStyle(sparse({ error }), { field: 'tie:error' })
    expect([...lit.colors.slice(0, 3)]).not.toEqual([160, 160, 160])
    expect([...lit.colors.slice(300, 303)]).toEqual([160, 160, 160]) // Infinity has no colour
  })
})
