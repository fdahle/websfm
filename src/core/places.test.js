// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { zlibSync } from 'fflate'
import { decodePlaces, nearestPlace, placeMessage, photosLocation, NEAR_KM, FAR_KM } from './places.js'
import { render } from './i18n/index.js'

// A small table in the file's own format.
function table(rows) {
  rows = [...rows].sort((a, b) => a.lat - b.lat)
  const n = rows.length
  const text = new TextEncoder().encode(rows.map((r) => `${r.cc}\t${r.name}`).join('\n'))
  const raw = new Uint8Array(4 + 8 * n + text.length)
  const v = new DataView(raw.buffer)
  v.setUint32(0, n, true)
  let prev = 0
  rows.forEach((r, i) => {
    const lat = Math.round(r.lat * 1e4)
    v.setInt32(4 + 4 * i, lat - prev, true)
    prev = lat
    v.setInt32(4 + 4 * n + 4 * i, Math.round(r.lon * 1e4), true)
  })
  raw.set(text, 4 + 8 * n)
  return decodePlaces(zlibSync(raw))
}

describe('places', () => {
  const t = table([
    { name: 'Delft', cc: 'NL', lat: 52.00667, lon: 4.35556 },
    { name: 'Rotterdam', cc: 'NL', lat: 51.9225, lon: 4.47917 },
    { name: 'Ithaca', cc: 'US', lat: 42.44063, lon: -76.49661 },
    { name: 'Longyearbyen', cc: 'SJ', lat: 78.2232, lon: 15.6267 },
  ])

  it('reads the table back', () => {
    expect(t.n).toBe(4)
    const i = t.name.indexOf('Ithaca')
    expect(t.lat[i]).toBeCloseTo(42.4406, 4)
    expect(t.lon[i]).toBeCloseTo(-76.4966, 4)
    expect(t.cc[i]).toBe('US')
  })

  it('finds the nearest place, by distance on the sphere', () => {
    // TU Delft campus: 2 km from Delft's centre, 13 km from Rotterdam's.
    const hit = nearestPlace(t, 4.3735, 51.999)
    expect(hit.name).toBe('Delft')
    expect(hit.km).toBeGreaterThan(1)
    expect(hit.km).toBeLessThan(2)
    // 0.1° of longitude at 78° N is about 2.3 km, at the equator 11 km.
    expect(nearestPlace(t, 15.7267, 78.2232).km).toBeCloseTo(2.28, 1)
  })

  it('names nothing far from every town, or without a position', () => {
    expect(nearestPlace(t, -30, 40)).toBeNull()
    expect(nearestPlace(t, NaN, 52)).toBeNull()
  })

  it('says near or how far, with the country the caller names', () => {
    expect(render(placeMessage({ name: 'Delft', cc: 'NL', km: NEAR_KM - 1 }, 'Netherlands'))).toBe(
      'Near Delft, Netherlands',
    )
    expect(render(placeMessage({ name: 'Ithaca', cc: 'US', km: 37.6 }, 'United States'))).toBe(
      '38 km from Ithaca, United States',
    )
    expect(render(placeMessage({ name: 'Ithaca', cc: 'US', km: 37.6 }, 'Vereinigte Staaten'), 'de')).toBe(
      '38 km von Ithaca, Vereinigte Staaten',
    )
    expect(placeMessage(null)).toBeNull()
  })

  it('reads the shipped table, and finds known towns in it', () => {
    const shipped = decodePlaces(new Uint8Array(readFileSync('public/places/places5000.bin.z')))
    expect(shipped.n).toBeGreaterThan(50_000)
    expect(nearestPlace(shipped, 4.3735, 51.999)?.name).toBe('Delft')
    // The example project, Aukerman Park in Ohio.
    const auk = nearestPlace(shipped, -81.6566, 41.2834)
    expect(auk?.cc).toBe('US')
    expect(auk.km).toBeLessThan(FAR_KM)
  })
})

describe('photosLocation', () => {
  it('takes the median fix, so one stray fix does not move it, rounded to 0.001°', () => {
    const metas = [
      { gpsLon: 4.37012, gpsLat: 52.0001 },
      { gpsLon: 4.37034, gpsLat: 52.0003 },
      { gpsLon: 120, gpsLat: -30 }, // a stray fix
      { gpsLon: 4.3702, gpsLat: 52.0002 },
      { gpsLon: 0, gpsLat: 0 }, // a camera without a fix writes 0, 0
      { gpsLon: null, gpsLat: null },
      null,
    ]
    expect(photosLocation(metas)).toEqual([4.37, 52.0])
    expect(photosLocation([{}, null])).toBeNull()
  })

  it('photos on both sides of the 180° meridian are there, not on the far side of the globe', () => {
    const at = (gpsLon) => ({ gpsLon, gpsLat: -16.8 })
    expect(photosLocation([179.99, 179.98, -179.98, -179.97].map(at))[0]).toSatisfy((l) => Math.abs(l) > 179.96)
    expect(photosLocation([179.99, -179.95, -179.93].map(at))).toEqual([-179.95, -16.8])
  })
})
