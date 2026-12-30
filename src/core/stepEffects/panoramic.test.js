// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { panoramicEffects as raw } from './panoramic.js'
import { renderAll } from '../i18n/index.js'
import { PANORAMIC_DEFAULTS } from '../defaults.user.js'

const panoramicEffects = (...a) => renderAll(raw(...a))

describe('panoramicEffects', () => {
  const preview = { n: 5, w: 6200, h: 7300, scanDeg: 70.4, segDeg: 16.2, aspect: 9 }
  it('words the split of every strip', () => {
    const e = panoramicEffects({ ...PANORAMIC_DEFAULTS, overlapPct: 20 }, { strips: 3, preview })
    expect(e.split).toBe('3 strips of 70° scan each → 5 segments of 6,200 × 7,300 px (16.2° each), overlapping 20 %.')
  })
  it('asks when the scans do not look panoramic, and waits for a scan size', () => {
    expect(panoramicEffects(PANORAMIC_DEFAULTS, { strips: 1, preview: { ...preview, aspect: 1.5 } }).split).toMatch(
      /are they panoramic\?$/,
    )
    expect(panoramicEffects(PANORAMIC_DEFAULTS, {}).split).toMatch(/^The layout appears/)
  })
  it('says what happens to the strips', () => {
    expect(panoramicEffects({ removeStrips: true }, {}).remove).toMatch(/^On: the strips are removed/)
    expect(panoramicEffects({ removeStrips: false }, {}).remove).toMatch(/^Off: the strips stay/)
  })
  it('words the split in German', () => {
    const e = renderAll(
      raw({ ...PANORAMIC_DEFAULTS, overlapPct: 20, removeStrips: true }, { strips: 3, preview }),
      'de',
    )
    expect(e.split).toBe(
      '3 Streifen mit je 70° Scan → 5 Segmente zu 6.200 × 7.300 px (je 16,2°), mit 20 % Überlappung.',
    )
  })
})
