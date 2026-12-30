// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { e57CrsProblem } from './e57Crs.js'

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
