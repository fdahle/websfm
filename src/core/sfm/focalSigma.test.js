// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { FOCAL_UNFIXED_SHARE, focalSigmaNote, focalSigmaShare, solvedLensSigma } from './focalSigma.js'

describe('focalSigmaNote', () => {
  it('turns σ into the share of the camera-to-ground distance heights can move', () => {
    // 5671 ± 3.2 px is 0.056 % — 9 cm at 165 m.
    expect(focalSigmaShare(5671, 3.2)).toBeCloseTo(3.2 / 5671, 12)
    const note = focalSigmaNote(5671, 3.2)
    expect(note).toContain('± 3.2 px')
    expect(note).toContain('± 0.06 %')
    // A tightly held focal keeps one significant figure rather than reading as zero.
    expect(focalSigmaNote(5671.1, 0.3)).toContain('± 0.005 %')
  })

  it('says the focal is not fixed when its σ passes the threshold, and what fixes it', () => {
    const fx = 1000
    expect(focalSigmaNote(fx, fx * FOCAL_UNFIXED_SHARE * 0.99)).toMatch(/^focal ±/)
    const unfixed = focalSigmaNote(fx, fx * FOCAL_UNFIXED_SHARE)
    expect(unfixed).toMatch(/not fixed/)
    expect(unfixed).toMatch(/GCPs/)
  })

  it('says nothing without a usable σ', () => {
    expect(focalSigmaNote(1000, NaN)).toBe('')
    expect(focalSigmaNote(1000, 0)).toBe('')
    expect(focalSigmaNote(0, 3)).toBe('')
  })
})

describe('solvedLensSigma', () => {
  it('keeps the solved terms, not a held one (NaN), a zero or the correlations', () => {
    const row = { fx: 2.5, cx: 0.8, cy: NaN, k1: 4e-4, k2: 0, p1: 1e-5, correlations: [['fx', 'k1', 0.7]] }
    expect(solvedLensSigma(row)).toEqual({ fx: 2.5, cx: 0.8, k1: 4e-4, p1: 1e-5 })
    expect(solvedLensSigma({ fx: NaN })).toBe(null)
    expect(solvedLensSigma(null)).toBe(null)
  })
})
