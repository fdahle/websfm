// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fieldCheckEffects } from './fieldCheck.js'
import { render } from '../i18n/index.js'
import { SHORT_MAX } from './format.js'

const long = (e, k, lang) => render(e[k].long, lang)
const short = (e, k, lang) => render(e[k].short, lang)

describe('fieldCheckEffects', () => {
  it('counts the photos Image Quality still has to score', () => {
    const e = fieldCheckEffects({ imageQuality: true }, { photos: 120, scored: 20 })
    expect(long(e, 'quality')).toMatch(/^Scores 100 photos/)
    expect(short(e, 'quality')).toBe('100 photos to score')
  })
  it('says when every photo is scored already, and when the step is off', () => {
    const done = fieldCheckEffects({ imageQuality: true }, { photos: 50, scored: 50 })
    expect(short(done, 'quality')).toBe('all scored')
    expect(long(done, 'quality')).toMatch(/50 photos/)
    const off = fieldCheckEffects({ imageQuality: false }, { photos: 50, scored: 0 })
    expect(short(off, 'quality')).toBe('off')
    expect(long(off, 'quality')).toMatch(/^Off/)
  })
  it('names the photo count and the Low presets of the alignment', () => {
    const e = fieldCheckEffects({ imageQuality: true }, { photos: 1234, scored: 0 })
    expect(long(e, 'align')).toMatch(/1,234 photos/)
    expect(long(e, 'align')).toMatch(/Low/)
    expect(short(e, 'align')).toBe('Low · 1,234 photos')
  })
  it('keeps every short fact within SHORT_MAX, in English and German', () => {
    for (const lang of ['en', 'de'])
      for (const s of [
        fieldCheckEffects({ imageQuality: true }, { photos: 123456, scored: 0 }),
        fieldCheckEffects({ imageQuality: true }, { photos: 9, scored: 9 }),
        fieldCheckEffects({ imageQuality: false }, { photos: 9 }),
      ])
        for (const k of ['quality', 'align', 'coverage'])
          expect(short(s, k, lang).length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
