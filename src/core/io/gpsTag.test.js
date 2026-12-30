// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { exifLonLat, hasExifGps } from './gpsTag.js'

describe('exifLonLat', () => {
  it('reads [lon, lat] from the tags, numbers or numeric strings', () => {
    expect(exifLonLat({ gpsLat: 52.01, gpsLon: 4.36 })).toEqual([4.36, 52.01])
    expect(exifLonLat({ gpsLat: '-33.9', gpsLon: '18.4' })).toEqual([18.4, -33.9])
  })

  it('keeps a position on the equator or the prime meridian', () => {
    expect(exifLonLat({ gpsLat: 0, gpsLon: 32.5 })).toEqual([32.5, 0])
    expect(exifLonLat({ gpsLat: 51.48, gpsLon: 0 })).toEqual([0, 51.48])
  })

  it('has no position for 0, 0, a missing or blank tag, or one out of range', () => {
    expect(exifLonLat({ gpsLat: 0, gpsLon: 0 })).toBeNull()
    expect(exifLonLat({ gpsLat: '0', gpsLon: '0' })).toBeNull()
    expect(exifLonLat({ gpsLat: 10 })).toBeNull()
    expect(exifLonLat({ gpsLat: '', gpsLon: 4 })).toBeNull()
    expect(exifLonLat({ gpsLat: 91, gpsLon: 4 })).toBeNull()
    expect(exifLonLat({ gpsLat: 10, gpsLon: -181 })).toBeNull()
    expect(exifLonLat(null)).toBeNull()
    expect(hasExifGps({ gpsLat: 0, gpsLon: 0 })).toBe(false)
    expect(hasExifGps({ gpsLat: 1, gpsLon: 0 })).toBe(true)
  })
})
