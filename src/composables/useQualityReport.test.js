// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { loadLanguage } from '../core/i18n/index.js'
import { scaleBarRows } from './useQualityReport.js'
import { msg } from '../core/i18n/msg.js'

describe('scaleBarRows', () => {
  it('writes a bar that cannot be measured with its reason as text', () => {
    const [row] = scaleBarRows([
      { name: 'A–B', enabled: true, reason: msg('scaleBars.reason.notMarker', { name: 'P7' }), residualM: null },
    ])
    expect(typeof row.residual).toBe('string')
    expect(row.residual).toMatch(/P7/)
  })
  it('writes a measured bar as its signed residual', () => {
    const [row] = scaleBarRows([{ name: 'A–B', enabled: false, knownDistanceM: 2, residualM: -0.0123 }])
    expect(row).toMatchObject({ used: 'no', known: '2.00000 m', residual: '−0.0123 m', normalized: '—' })
  })
  it('writes the rows in the report language', async () => {
    await loadLanguage('de')
    const [row] = scaleBarRows([{ name: 'A–B', enabled: true, knownDistanceM: 2, residualM: 0.0123 }], 'de')
    expect(row).toMatchObject({ used: 'ja', known: '2,00000 m', sigma: 'gleich gewichtet', residual: '+0,0123 m' })
  })
})
