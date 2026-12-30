// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  crossesAntimeridian,
  joinLongitudes,
  lonLatBox,
  nextTo,
  splitBox,
  wrapLongitude,
  overMeridian,
} from './longitude.js'
import { transform, xTurn } from './crs.js'

describe('joinLongitudes', () => {
  it('leaves longitudes on one side of the 180° meridian as they are', () => {
    for (const lons of [[], [5], [179.9, 179.95], [-179.9, -170], [-60, 100]]) expect(joinLongitudes(lons)).toBe(lons)
  })

  it('joins both sides into the smallest span, its centre on the one world', () => {
    const cases = [
      [179.9, -179.9],
      [179.9, 179.95, -179],
      [170, -179.9, -179.8],
      [-100, 100, 120], // the Pacific, wider than half the way to either side
    ]
    for (const lons of cases) {
      const out = joinLongitudes(lons)
      const span = Math.max(...out) - Math.min(...out)
      const centre = (Math.max(...out) + Math.min(...out)) / 2
      expect(span, String(lons)).toBeLessThan(180)
      expect(centre).toBeGreaterThanOrEqual(-180)
      expect(centre).toBeLessThan(180)
      out.forEach((v, i) => expect(wrapLongitude(v)).toBeCloseTo(wrapLongitude(lons[i]), 9))
    }
  })

  it('keeps positions all around the globe', () => {
    const lons = [-135, -45, 45, 135]
    expect(joinLongitudes(lons)).toEqual(lons)
  })
})

describe('lonLatBox and splitBox', () => {
  it('is the plain box away from the meridian, and one box over it', () => {
    const plain = [
      [3, -1],
      [1, 2],
      [NaN, 0],
    ]
    expect(lonLatBox(plain)).toEqual([1, -1, 3, 2])
    expect(crossesAntimeridian(lonLatBox(plain))).toBe(false)
    expect(lonLatBox([])).toBeNull()
    const over = lonLatBox([
      [-179.7, -17],
      [179.9, -16],
    ])
    expect(over[2] - over[0]).toBeCloseTo(0.4, 9)
    expect(crossesAntimeridian(over)).toBe(true)
  })

  it('splits into parts within ±180 that add up to the box', () => {
    expect(splitBox([1, 2, 3, 4])).toEqual([[1, 2, 3, 4]])
    expect(splitBox([-200, 0, 200, 1])).toEqual([[-180, 0, 180, 1]])
    for (const box of [
      [179.5, -17, 181, -16],
      [-181, -17, -179.5, -16],
    ]) {
      const parts = splitBox(box)
      expect(parts).toHaveLength(2)
      for (const [w, , e] of parts) {
        expect(w).toBeGreaterThanOrEqual(-180)
        expect(e).toBeLessThanOrEqual(180)
        expect(e).toBeGreaterThan(w)
      }
      expect(parts.reduce((s, [w, , e]) => s + e - w, 0)).toBeCloseTo(1.5, 9)
    }
  })
})

describe('nextTo and xTurn', () => {
  it('moves by whole turns only, and keeps a value that is near exactly', () => {
    expect(nextTo(0.1 + 0.2, 10)).toBe(0.1 + 0.2)
    expect(nextTo(-179.9, 180)).toBeCloseTo(180.1, 9)
    expect(nextTo(539, 0)).toBeCloseTo(179, 9)
  })

  it('a turn is what the projection repeats by, where it does', () => {
    expect(xTurn('EPSG:4326')).toBe(360)
    const x = (lon) => transform([lon, 0], 'EPSG:4326', 'EPSG:3857')[0]
    expect(xTurn('EPSG:3857')).toBeCloseTo(4 * x(90), 3)
    expect(xTurn('EPSG:32760')).toBeNull()
  })
})

describe('overMeridian', () => {
  it('tells content on both sides of 180° from content that only spans much of the globe', () => {
    expect(overMeridian([179.9, -179.8])).toBe(true)
    expect(overMeridian([179.9, 180.2])).toBe(true) // counted past it
    expect(overMeridian([179.9, -179.8, 0])).toBe(true) // with a point left at 0, 0
    expect(overMeridian([-75, 10, 80])).toBe(false)
    expect(overMeridian([179, 180])).toBe(false)
    expect(overMeridian([NaN])).toBe(false)
    expect(overMeridian([])).toBe(false)
    expect(overMeridian([90, -95], 200)).toBe(true)
  })
})
