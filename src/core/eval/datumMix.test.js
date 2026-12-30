// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { datumMixFindings, datumMixMessage } from './datumMix.js'
import { render, loadLanguage } from '../i18n/index.js'

// Offsets about `mean` with a ±`spread` alternation.
const around = (mean, spread, n = 8) => Array.from({ length: n }, (_, i) => mean + (i % 2 ? spread : -spread))

describe('datumMixFindings', () => {
  it('names an offset of +N with little scatter: the model ellipsoidal, the reference geoid', () => {
    const [f] = datumMixFindings({ groups: [{ kind: 'poses', dz: around(47.2, 0.4) }], N: 47.5 })
    expect(f).toMatchObject({ kind: 'poses', n: 8, sense: 'ellipsoidal' })
    expect(f.mean).toBeCloseTo(47.2, 9)
  })

  it('names −N the other way round, and works in feet', () => {
    const ft = 0.3048
    const [f] = datumMixFindings({
      groups: [{ kind: 'checkpoints', dz: around(-30 / ft, 0.5) }],
      N: 30,
      metresPerUnit: ft,
    })
    expect(f.sense).toBe('geoid')
    expect(f.geoid).toBeCloseTo(30 / ft, 9)
  })

  it('leaves alone an offset of another size, one lost in the scatter, too few points and a flat geoid', () => {
    const N = 47.5
    expect(datumMixFindings({ groups: [{ kind: 'poses', dz: around(20, 0.4) }], N })).toEqual([])
    expect(datumMixFindings({ groups: [{ kind: 'poses', dz: around(47, 30) }], N })).toEqual([])
    expect(datumMixFindings({ groups: [{ kind: 'poses', dz: [47, 47.5] }], N })).toEqual([])
    expect(datumMixFindings({ groups: [{ kind: 'poses', dz: around(1.5, 0.05) }], N: 1.5 })).toEqual([])
    expect(datumMixFindings({ groups: [{ kind: 'poses', dz: around(47, 0.4) }], N: null })).toEqual([])
  })

  it('words the finding for the report in English and German', async () => {
    const [f] = datumMixFindings({ groups: [{ kind: 'demGcps', dz: around(47.2, 0.4) }], N: 47.5 })
    const m = datumMixMessage(f, (v) => `${v.toFixed(1)} m`)
    expect(render(m)).toBe(
      'The DEM against the GCPs: 8 points sit 47.2 m apart on average, about the geoid undulation here (47.5 m). ' +
        'The DEM’s heights look ellipsoidal and the GCPs’ orthometric (above the geoid). Check the vertical datum ' +
        'each was imported with.',
    )
    await loadLanguage('de')
    expect(render(m, 'de')).toMatch(/^Das DEM gegenüber den GCPs: 8 Punkte liegen im Mittel 47.2 m auseinander/)
  })
})
