// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { copyTextOf } from './copyValue.js'

describe('copyTextOf', () => {
  it('copies the bound text before the shown text', () => {
    expect(copyTextOf('0.42', '0.42 px')).toBe('0.42')
    expect(copyTextOf(695, '695')).toBe('695')
  })
  it('falls back to the shown text, trimmed', () => {
    expect(copyTextOf(undefined, '  4.2 cm \n')).toBe('4.2 cm')
    expect(copyTextOf(null, 'EPSG:32617')).toBe('EPSG:32617')
  })
  it('copies nothing for an empty value or the dash of a missing one', () => {
    expect(copyTextOf(undefined, '')).toBe('')
    expect(copyTextOf('—', '—')).toBe('')
    expect(copyTextOf(undefined, ' - ')).toBe('')
  })
  it('keeps a zero', () => {
    expect(copyTextOf(0, '0')).toBe('0')
  })
})
