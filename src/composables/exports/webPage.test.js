// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { joinBoxes } from './webPage.js'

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
