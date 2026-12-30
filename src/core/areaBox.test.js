// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  bboxCentre,
  bboxSizeKm,
  bboxFacts,
  parseLatLon,
  boxAround,
  boxRing,
  normalizeBox,
  boxFromDegrees,
  boxToDegrees,
  placeSearchUrl,
  placesFromAnswer,
} from './areaBox.js'

describe('the area on the ground', () => {
  it('has its centre and its size in km, narrower east-west away from the equator', () => {
    expect(bboxCentre([4, 52, 5, 53])).toEqual([4.5, 52.5])
    const eq = bboxSizeKm([0, -0.5, 1, 0.5])
    expect(eq.width).toBeCloseTo(111.32, 1)
    expect(eq.height).toBeCloseTo(111.32, 1)
    // At 60° a degree of longitude is half as long.
    expect(bboxSizeKm([0, 59.99, 1, 60.01]).width).toBeCloseTo(55.66, 1)
  })

  it('states the centre as magnitudes with their hemispheres', () => {
    expect(bboxFacts([-71, -34, -70, -33])).toMatchObject({ lat: 33.5, ns: 's', lon: 70.5, ew: 'w' })
    expect(bboxFacts([4, 52, 5, 53])).toMatchObject({ lat: 52.5, ns: 'n', lon: 4.5, ew: 'e' })
  })
})

describe('parseLatLon', () => {
  const at = (s) => parseLatLon(s)?.map((v) => Math.round(v * 1e4) / 1e4) ?? null

  it('reads latitude first, as map sites copy a position', () => {
    expect(at('52.0116, 4.3571')).toEqual([4.3571, 52.0116])
    expect(at('52.0116 4.3571')).toEqual([4.3571, 52.0116])
    expect(at('-33.92, 18.42')).toEqual([18.42, -33.92])
  })

  it('reads hemisphere letters in either order, and degrees, minutes and seconds', () => {
    expect(at('52.0116° N, 4.3571° E')).toEqual([4.3571, 52.0116])
    expect(at('33.92 S, 18.42 E')).toEqual([18.42, -33.92])
    expect(at('4.3571 E 52.0116 N')).toEqual([4.3571, 52.0116])
    expect(at('52.01 N 4.36 W')).toEqual([-4.36, 52.01])
    expect(at(`52°0'41.8"N 4°21'25.6"E`)).toEqual([4.3571, 52.0116])
  })

  it('keeps the minus of a position less than a degree from the equator or Greenwich', () => {
    expect(at(`51°30'26", -0°7'39"`)).toEqual([-0.1275, 51.5072])
    expect(at(`-0°30', 100°`)).toEqual([100, -0.5])
    expect(at('51.5, -0.1275')).toEqual([-0.1275, 51.5])
  })

  it('reads decimal commas when both numbers have one', () => {
    expect(at('52,0116; 4,3571')).toEqual([4.3571, 52.0116])
    expect(at('52,0116 4,3571')).toEqual([4.3571, 52.0116])
  })

  it('reads nothing from a place name, one number, three, a value out of range or two latitudes', () => {
    for (const s of ['Delft', '52.0116', '52.0116, 4.3571, 7', '91, 4', '10, 181', '52 N 4 N', '', null])
      expect(parseLatLon(s)).toBeNull()
  })
})

describe('boxAround and boxRing', () => {
  it('makes a box the given size on the ground around a point', () => {
    const b = boxAround([4.36, 52.01], 2)
    const { width, height } = bboxSizeKm(b)
    expect(width).toBeCloseTo(2, 2)
    expect(height).toBeCloseTo(2, 2)
    expect(bboxCentre(b)[0]).toBeCloseTo(4.36, 10)
  })

  it('keeps a box on one world: a repeated copy moves back, one over the 180° meridian stays whole', () => {
    const fiji = boxAround([179.9, -17.5], 50)
    expect(bboxSizeKm(fiji).width).toBeCloseTo(50, 1)
    expect(fiji[2]).toBeGreaterThan(180)
    // The same box drawn from the other side of the world, or a turn away.
    normalizeBox([fiji[0] - 360, fiji[1], fiji[2] - 360, fiji[3]]).forEach((v, i) => expect(v).toBeCloseTo(fiji[i], 9))
    expect(normalizeBox([-200, 10, 200, 20])).toEqual([-180, 10, 180, 20])
    // Drawn one world to the east, the same box comes back.
    expect(normalizeBox([364, 52, 365, 53])).toEqual([4, 52, 5, 53])
    expect(normalizeBox([-200, 10, -190, 20])).toEqual([160, 10, 170, 20])
    expect(normalizeBox([4, -95, 5, 95])).toEqual([4, -90, 5, 90])
  })

  it('reads and writes a box over the 180° meridian with its west above its east', () => {
    expect(boxFromDegrees([4, 52, 5, 53])).toEqual([4, 52, 5, 53])
    const box = boxFromDegrees([179.5, -17, -179, -16])
    expect(box[2] - box[0]).toBeCloseTo(1.5, 9)
    boxToDegrees(box).forEach((v, i) => expect(v).toBeCloseTo([179.5, -17, -179, -16][i], 9))
    // A west and an east swapped by mistake is no box around the rest of the globe.
    for (const bad of [
      [5, 52, 4, 53],
      [4, 53, 5, 52],
      [4, 52, 4, 53],
      [179, -17, 181, -16],
      [4, NaN, 5, 53],
    ])
      expect(boxFromDegrees(bad), bad.join(' ')).toBeNull()
  })

  it('rings a box with points along every edge, closed', () => {
    const ring = boxRing([0, 0, 1, 2], 4)
    expect(ring).toHaveLength(17)
    expect(ring[0]).toEqual(ring[16])
    expect(ring).toContainEqual([0.5, 0])
    expect(ring).toContainEqual([1, 1])
    for (const [x, y] of ring) expect(x === 0 || x === 1 || y === 0 || y === 2).toBe(true)
  })
})

describe('place search', () => {
  it('asks Nominatim for JSON in the user’s language', () => {
    const url = new URL(placeSearchUrl(' Delft ', { language: 'de', limit: 3 }))
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(url.searchParams.get('q')).toBe('Delft')
    expect(url.searchParams.get('format')).toBe('jsonv2')
    expect(url.searchParams.get('limit')).toBe('3')
    expect(url.searchParams.get('accept-language')).toBe('de')
  })

  it('turns the answer into places with a west-south-east-north box', () => {
    const places = placesFromAnswer([
      {
        display_name: 'Delft, South Holland, Netherlands',
        type: 'city',
        lat: '52.0115',
        lon: '4.3571',
        boundingbox: ['51.966', '52.033', '4.320', '4.411'],
      },
      { display_name: 'no position', lat: 'x', lon: '1' },
      { name: 'No box', lat: '1', lon: '2' },
    ])
    expect(places).toEqual([
      {
        name: 'Delft, South Holland, Netherlands',
        kind: 'city',
        centre: [4.3571, 52.0115],
        bbox: [4.32, 51.966, 4.411, 52.033],
      },
      { name: 'No box', kind: '', centre: [2, 1], bbox: null },
    ])
    expect(placesFromAnswer(null)).toEqual([])
  })
})
