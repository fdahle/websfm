// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { cutFeatures, cutGeometry } from './antimeridian.js'

const area = (ring) => Math.abs(ring.slice(1).reduce((s, q, i) => s + ring[i][0] * q[1] - q[0] * ring[i][1], 0) / 2)
const polygonArea = ([outer, ...holes]) => area(outer) - holes.reduce((s, h) => s + area(h), 0)
const polygonsOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
const wrap = (lon) => (lon > 180 ? lon - 360 : lon)
// A polygon drawn around 180° in one piece, given as a transform to longitude gives it.
const torn = (...rings) => ({
  type: 'Polygon',
  coordinates: rings.map((r) => [...r, r[0]].map(([x, y]) => [wrap(x), y])),
})

// Every ring closed, within ±180, and with no edge across the map.
function wellFormed(geometry) {
  for (const p of polygonsOf(geometry))
    for (const r of p) {
      expect(r.at(-1)).toEqual(r[0])
      for (const [x] of r) expect(Math.abs(x)).toBeLessThanOrEqual(180)
      r.slice(1).forEach((q, i) => expect(Math.abs(q[0] - r[i][0])).toBeLessThan(180))
    }
}

describe('cutGeometry', () => {
  it('leaves geometry off the meridian as it is', () => {
    for (const g of [
      { type: 'Point', coordinates: [180, 1] },
      { type: 'Polygon', coordinates: [[[179, 0], [180, 0], [180, 1], [179, 0]]] }, // prettier-ignore
      { type: 'LineString', coordinates: [[-10, 0], [10, 0]] }, // prettier-ignore
      null,
    ])
      expect(cutGeometry(g)).toBe(g)
    const utm = { type: 'LineString', coordinates: [[0, 0], [9e5, 0]] } // prettier-ignore
    expect(cutGeometry(utm, null)).toBe(utm)
  })

  it('cuts a square into its two halves', () => {
    const g = cutGeometry(torn([[179, 0], [182, 0], [182, 2], [179, 2]])) // prettier-ignore
    expect(g.type).toBe('MultiPolygon')
    wellFormed(g)
    const [west, east] = g.coordinates
    expect(polygonArea(west)).toBeCloseTo(2, 9) // 179 to 180
    expect(polygonArea(east)).toBeCloseTo(4, 9) // -180 to -178
    expect(Math.min(...west[0].map((c) => c[0]))).toBe(179)
    expect(Math.max(...east[0].map((c) => c[0]))).toBe(-178)
  })

  it('takes it from either side, and in either direction', () => {
    const square = [[179, 0], [182, 0], [182, 2], [179, 2]] // prettier-ignore
    for (const ring of [square, [...square].reverse(), [...square.slice(1), square[0]]]) {
      const g = cutGeometry(torn(ring))
      wellFormed(g)
      expect(g.coordinates.map(polygonArea).sort()).toEqual([2, 4])
    }
  })

  it('gives a concave polygon a ring per piece', () => {
    // A U opening east: its two arms lie past the meridian, its back before it.
    const g = cutGeometry(torn([[179, 0], [182, 0], [182, 1], [179.5, 1], [179.5, 2], [182, 2], [182, 3], [179, 3]])) // prettier-ignore
    wellFormed(g)
    expect(g.coordinates).toHaveLength(3)
    expect(g.coordinates.map((p) => polygonArea(p)).sort()).toEqual([2, 2, 2.5])
  })

  it('keeps holes: one on a side, and one the meridian runs through', () => {
    const outer = [[178, 0], [182, 0], [182, 4], [178, 4]] // prettier-ignore
    const onSide = [[181, 1], [181, 2], [181.5, 2], [181.5, 1]] // prettier-ignore
    const across = [[179.5, 1], [179.5, 2], [180.5, 2], [180.5, 1]] // prettier-ignore
    for (const holes of [
      [onSide, across],
      // Drawn the same way round as the outer ring, as some files have them.
      [[...onSide].reverse(), [...across].reverse()],
    ]) {
      const g = cutGeometry(torn(outer, ...holes))
      wellFormed(g)
      const [west, east] = g.coordinates
      expect(polygonArea(west)).toBeCloseTo(7.5, 9)
      expect(polygonArea(east)).toBeCloseTo(7, 9)
      expect(east).toHaveLength(2)
    }
  })

  it('closes a polygon around the pole along it', () => {
    const g = cutGeometry(torn([[-90, -80], [0, -80], [90, -80], [179, -80], [-179, -80]])) // prettier-ignore
    for (const p of polygonsOf(g)) for (const [x] of p[0]) expect(Math.abs(x)).toBeLessThanOrEqual(180)
    expect(polygonsOf(g).reduce((s, p) => s + polygonArea(p), 0)).toBeCloseTo(3600, 6)
  })

  it('does not cut a polygon that only touches the meridian', () => {
    const g = cutGeometry({
      type: 'Polygon',
      coordinates: [[[179, 0], [-180, 0], [-180, 1], [179, 0]]], // prettier-ignore
    })
    expect(g).toEqual({ type: 'Polygon', coordinates: [[[179, 0], [180, 0], [180, 1], [179, 0]]] }) // prettier-ignore
  })

  it('cuts a line at each crossing', () => {
    const line = { type: 'LineString', coordinates: [[179, 0], [-179, 2], [179, 4]] } // prettier-ignore
    expect(cutGeometry(line)).toEqual({
      type: 'MultiLineString',
      coordinates: [
        [[179, 0], [180, 1]],
        [[-180, 1], [-179, 2], [-180, 3]],
        [[180, 3], [179, 4]],
      ], // prettier-ignore
    })
  })

  it('cuts in the unit of the map', () => {
    const g = cutGeometry({ type: 'LineString', coordinates: [[99, 0], [-99, 2]] }, 200) // prettier-ignore
    expect(g.coordinates).toEqual([[[99, 0], [100, 1]], [[-100, 1], [-99, 2]]]) // prettier-ignore
  })

  it('cuts every feature of a collection and keeps the rest', () => {
    const fc = {
      type: 'FeatureCollection',
      name: 'n',
      features: [{ type: 'Feature', properties: { a: 1 }, geometry: torn([[179, 0], [181, 0], [181, 1]]) }], // prettier-ignore
    }
    const out = cutFeatures(fc)
    expect(out.name).toBe('n')
    expect(out.features[0].properties).toEqual({ a: 1 })
    expect(out.features[0].geometry.type).toBe('MultiPolygon')
    expect(cutFeatures(fc, null)).toBe(fc)
  })
})
