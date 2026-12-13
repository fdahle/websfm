import { describe, it, expect } from 'vitest'
import { cloudUnits, formatMeasure } from './cloudUnits.js'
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
})
