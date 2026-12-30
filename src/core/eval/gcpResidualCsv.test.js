// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { gcpResidualCsv } from './gcpResidualCsv.js'

describe('gcpResidualCsv', () => {
  it('writes each control point and checkpoint with its residuals, markers left out', () => {
    const gcps = [
      {
        id: 'a',
        name: 'P1',
        role: 'control',
        x: 500000,
        y: 6000000,
        z: 120,
        accuracyX: 0.02,
        accuracyY: 0.02,
        accuracyZ: 0.03,
      },
      { id: 'b', name: 'C, 2', role: 'check', x: 500100, y: 6000100, z: 121 },
      { id: 'm', name: 'M', role: 'marker' },
    ]
    const rows = [
      {
        gcpId: 'a',
        name: 'P1',
        role: 'control',
        viewCount: 5,
        dx: 0.01,
        dy: -0.02,
        dz: 0.03,
        dTotal: 0.0374,
        k: 0.9996,
        observations: [{ reprojPx: 0.3 }, { reprojPx: 0.4 }],
        normalized: 0.8,
        looDx: 0.02,
        looDy: 0,
        looDz: 0.05,
        looTotal: 0.054,
      },
      { gcpId: 'b', name: 'C, 2', role: 'check', viewCount: 3, dx: 0.04, dy: 0.01, dz: -0.06, dTotal: 0.073 },
      { gcpId: 'm', name: 'M', role: 'marker', viewCount: 2 },
    ]
    const csv = gcpResidualCsv(rows, gcps, { crs: 'EPSG:32632', unit: 'm', verticalDatum: 'geoid:EGM2008' })
    const lines = csv.trim().split('\n')
    expect(lines[0]).toMatch(/EPSG:32632 \(m\)/)
    expect(lines[1]).toMatch(/k = 0\.99960000/)
    const data = lines.filter((l) => !l.startsWith('#')).slice(1)
    expect(data).toHaveLength(2)
    expect(data[0].split(',').slice(0, 14)).toEqual([
      'P1',
      'control',
      '500000.0000',
      '6000000.0000',
      '120.0000',
      '0.0200',
      '0.0200',
      '0.0300',
      '5',
      '0.0100',
      '-0.0200',
      '0.0300',
      '0.0374',
      '0.354',
    ])
    expect(data[1].startsWith('"C, 2",check')).toBe(true)
  })
})
