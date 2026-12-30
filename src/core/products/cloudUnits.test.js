// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cloudUnits, formatMeasure, readableMetric } from './cloudUnits.js'
import { render } from '../i18n/index.js'

describe('cloudUnits', () => {
  it('labels a computed cloud in metres only when the project frame supplies them', () => {
    expect(cloudUnits({}, { source: 'georef', scale: 2.5 })).toEqual({ scale: 2.5, unit: 'm', label: 'm' })
    expect(cloudUnits({}, { source: 'scalebars', scale: 0.1 }).unit).toBe('m')
    expect(cloudUnits({}, { source: null, scale: 1 })).toEqual({ scale: 1, unit: 'model', label: 'model units' })
  })

  it('never applies a project scale to an imported cloud', () => {
    expect(cloudUnits({ imported: true }, { source: 'georef', scale: 2.5 })).toEqual({
      scale: 1,
      unit: 'source',
      label: 'file units',
    })
  })

  it('formats with a unit, never bare', () => {
    const u = cloudUnits({}, { source: 'georef', scale: 2 })
    expect(render(formatMeasure(3, u, 2))).toBe('12 m²')
    // In the language the app shows: 1.5 in English, 1,5 in German.
    expect(render(formatMeasure(1.5, cloudUnits({}, null), 1))).toBe('1.5 model units')
    expect(render(formatMeasure(1.5, cloudUnits({}, null), 1), 'de')).toBe('1,5 Modelleinheiten')
    expect(render(formatMeasure(2, cloudUnits({ imported: true }, null), 3))).toBe('2 file units³')
    expect(formatMeasure(NaN, u)).toBe('—')
  })

  it('shows metres in the unit that reads best, and leaves other units alone', () => {
    const m = cloudUnits({}, { source: 'georef', scale: 1 })
    expect(render(formatMeasure(0.042, m, 1))).toBe('4.2 cm')
    expect(render(formatMeasure(0.0042, m, 1))).toBe('4.2 mm')
    expect(render(formatMeasure(3100, m, 1))).toBe('3.1 km')
    expect(render(formatMeasure(24_000, m, 2))).toBe('2.4 ha')
    expect(render(formatMeasure(3.5e6, m, 2))).toBe('3.5 km²')
    expect(render(formatMeasure(24_000, m, 3))).toBe('24,000 m³')
    expect(render(formatMeasure(0.042, cloudUnits({}, null), 1))).toBe('0.042 model units')
  })
})

describe('readableMetric', () => {
  it('changes the unit, never the quantity', () => {
    for (const [v, p] of [
      [0.0001, 1],
      [0.5, 1],
      [12, 1],
      [5e4, 1],
      [-0.3, 1],
      [9e3, 2],
      [2e4, 2],
      [7e6, 2],
      [1e5, 3],
    ]) {
      const { v: out, unit } = readableMetric(v, p)
      const back = { 'mm': 1e-3, 'cm': 1e-2, 'm': 1, 'km': 1e3, 'm²': 1, 'ha': 1e4, 'km²': 1e6, 'm³': 1 }[unit]
      expect(out * back).toBeCloseTo(v, 9)
    }
    expect(readableMetric(0, 1)).toEqual({ v: 0, unit: 'm' })
  })
})
