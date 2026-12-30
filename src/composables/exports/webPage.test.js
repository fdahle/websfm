// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { clipCompareBox, joinBoxes, overlapBox } from './webPage.js'

describe('joinBoxes', () => {
  it('holds both boxes', () => {
    expect(joinBoxes([8, 50, 9, 51], [8.5, 49, 10, 50.5])).toEqual([8, 49, 10, 51])
    expect(joinBoxes(null, [1, 2, 3, 4])).toEqual([1, 2, 3, 4])
    expect(joinBoxes([1, 2, 3, 4], undefined)).toEqual([1, 2, 3, 4])
  })
  it('keeps two boxes on either side of the 180° meridian together, not around the globe', () => {
    // The second is written from the other side: −181 … −179 is 179 … 181.
    expect(joinBoxes([179, -18, 181, -16], [-181, -17, -179, -15])).toEqual([179, -18, 181, -15])
    expect(joinBoxes([179.5, -18, 179.9, -16], [-179.9, -17, -179.5, -15])).toEqual([179.5, -18, 180.5, -15])
  })
})

describe('overlapBox and clipCompareBox', () => {
  it('clips a large regional reference raster around the primary site and keeps disjoint boxes whole', () => {
    const site = [8.5, 47.3, 8.51, 47.31]
    const regional = [8.0, 47.0, 9.0, 48.0]
    const clipped = clipCompareBox(site, regional, 0.25)
    expect(clipped[0]).toBeCloseTo(8.5 - 0.0025, 6)
    expect(clipped[2]).toBeCloseTo(8.51 + 0.0025, 6)
    expect(clipped[1]).toBeCloseTo(47.3 - 0.0025, 6)
    expect(clipped[3]).toBeCloseTo(47.31 + 0.0025, 6)

    const disjoint = [10.0, 47.0, 10.1, 47.1]
    expect(overlapBox(site, disjoint)).toBeNull()
    expect(clipCompareBox(site, disjoint)).toEqual(disjoint)
  })

  it('finds overlap across the 180° meridian', () => {
    expect(overlapBox([179.8, -17, 180.2, -16], [-180.1, -16.8, -179.5, -16.2])).toEqual([179.9, -16.8, 180.2, -16.2])
  })
})
