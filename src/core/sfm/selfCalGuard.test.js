// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { validateSelfCalUpdate } from './selfCalGuard.js'

const base = { fx: 2400, fy: 2400, cx: 1500, cy: 1100 }
const input = (proposed) => ({
  before: base,
  proposed: { ...base, ...proposed },
  nominalFx: 2400,
  width: 3000,
  height: 2200,
})

describe('validateSelfCalUpdate', () => {
  it('accepts the healthy South Building-scale correction', () => {
    expect(validateSelfCalUpdate(input({ fx: 2566, fy: 2566, k1: -0.06, k2: 0.15, k3: -0.18 })).ok).toBe(true)
  })

  it('rejects a single-pass focal runaway', () => {
    const v = validateSelfCalUpdate(input({ fx: 3905, fy: 3905, k1: -0.53 }))
    expect(v).toMatchObject({ ok: false, code: 'focal-step' })
  })

  // DJI P4 RTK (EuroSDR, 2026-11-25): the focal drifted from its EXIF 3,648 px to 2,480 px
  // while the model was small; the whole-model solve that returns it to 3,340 px is a 35 %
  // step, and must pass. The same step away from the EXIF value stays a runaway.
  it('lets a large step back towards the nominal focal through, not one away from it', () => {
    const p4 = { fx: 3648, fy: 3648, cx: 2736, cy: 1824 }
    const run = (beforeFx, proposedFx) =>
      validateSelfCalUpdate({
        before: { ...p4, fx: beforeFx, fy: beforeFx },
        proposed: { ...p4, fx: proposedFx, fy: proposedFx, k1: -0.27, k2: 0.11 },
        nominalFx: 3648,
        width: 5472,
        height: 3648,
      })
    expect(run(2480, 3340).ok).toBe(true)
    expect(run(2480, 3650).ok).toBe(true)
    expect(run(3648, 2400)).toMatchObject({ ok: false, code: 'focal-step' })
    // Past the nominal and further from it than before: still a runaway.
    expect(run(3000, 4400)).toMatchObject({ ok: false, code: 'focal-step' })
  })

  it('rejects cumulative drift even when the latest step is modest', () => {
    const v = validateSelfCalUpdate({ ...input({ fx: 3533, fy: 3533 }), before: { ...base, fx: 2842, fy: 2842 } })
    expect(v).toMatchObject({ ok: false, code: 'focal-nominal' })
  })

  it('rejects a bag with no inverse at the OBSERVED corner, keeps an invertible one', () => {
    // 4000×3000, f=3000: the observed corner radius is 0.833. k1 = −0.3 keeps the
    // radial scale positive there (the old test passed it) but r·s(r²) peaks at
    // ≈0.73 < 0.833, so the fold has nothing to map corner keypoints to.
    const at = (k) =>
      validateSelfCalUpdate(
        {
          before: { fx: 3000, fy: 3000, cx: 2000, cy: 1500 },
          proposed: { fx: 3000, fy: 3000, cx: 2000, cy: 1500, ...k },
          nominalFx: 3000,
          width: 4000,
          height: 3000,
        },
        { maxCornerShiftFrac: 1 },
      )
    expect(at({ k1: -0.3 }).code).toBe('radial-fold')
    expect(at({ k1: -0.1 }).ok).toBe(true)
    expect(at({ k1: -0.15, k2: 0.02 }).ok).toBe(true)
  })

  // Review of 2026-11-22, finding B: the corner check saw the radial terms only.
  describe('decentring p1, p2', () => {
    const at = (p, opts) =>
      validateSelfCalUpdate(
        {
          before: { fx: 3000, fy: 3000, cx: 2000, cy: 1500 },
          proposed: { fx: 3000, fy: 3000, cx: 2000, cy: 1500, ...p },
          nominalFx: 3000,
          width: 4000,
          height: 3000,
        },
        opts,
      )
    it('rejects decentring far beyond a real lens, keeps a real one', () => {
      expect(at({ p1: 0.1, p2: 0.1 }).code).toBe('decentring')
      expect(at({ p1: -0.02 }).code).toBe('decentring')
      expect(at({ p1: 0.00019, p2: -0.00006 }).ok).toBe(true)
    })
    it('counts the decentring shift at the corners', () => {
      // p1 = p2 = 0.1 at a 4000×3000 corner: Δ = 0.1·(2ab + r² + 2a²) ≈ 0.29 in normalised
      // units, 876 px, 17.5 % of the diagonal. Above a 15 % limit, rejected as a shift.
      const v = at({ p1: 0.1, p2: 0.1 }, { maxDecentring: 1, maxCornerShiftFrac: 0.15 })
      expect(v.code).toBe('radial-shift')
      expect(v.reason).toMatch(/17\.5%/)
      expect(at({ p1: 0.1, p2: 0.1 }, { maxDecentring: 1, maxCornerShiftFrac: 0.2 }).ok).toBe(true)
    })
  })

  describe('frame terms b1, b2', () => {
    const at = (b) =>
      validateSelfCalUpdate({
        before: { fx: 3000, fy: 3000, cx: 2000, cy: 1500 },
        proposed: { fx: 3000, fy: 3000, cx: 2000, cy: 1500, ...b },
        nominalFx: 3000,
        width: 4000,
        height: 3000,
      })
    it('rejects an affinity no frame has, keeps a real one', () => {
      expect(at({ b1: 0.03 * 3000 }).code).toBe('affinity')
      expect(at({ b2: -0.03 * 3000 }).code).toBe('affinity')
      expect(at({ b1: 4.2, b2: -1.3 }).ok).toBe(true)
    })
  })

  it('rejects a folded radial curve and a runaway principal point', () => {
    expect(validateSelfCalUpdate(input({ k1: -10 })).code).toBe('radial-fold')
    expect(validateSelfCalUpdate(input({ cx: 2200 })).code).toBe('principal-point')
  })

  // The CA213732V strip: 10137×9600 scans with no focal in the metadata, so resolveK
  // guesses fx = 10137. The focal pre-solve proposed 7106 (−29.9 %); the true focal is
  // ~6700. Against an EXIF focal that step is a runaway; against a guess it is the fix.
  describe('a default-FOV focal guess', () => {
    const guess = { fx: 10137, fy: 10137, cx: 5068.5, cy: 4800 }
    const presolve = (fx, focalIsGuess) =>
      validateSelfCalUpdate({
        before: guess,
        proposed: { ...guess, fx, fy: fx },
        nominalFx: 10137,
        width: 10137,
        height: 9600,
        focalIsGuess,
      })

    it('rejects the TMA pre-solve step when the focal is treated as measured', () => {
      expect(presolve(7106, false)).toMatchObject({ ok: false, code: 'focal-step' })
    })

    it('accepts it, and the true focal, when the focal is only a guess', () => {
      expect(presolve(7106, true).ok).toBe(true)
      expect(presolve(6700, true).ok).toBe(true)
    })

    it('still bounds a guess: fx must stay within [0.3, 1.7] × the guess', () => {
      expect(presolve(10137 * 0.35, true).code).toBe('focal-step') // a 65 % jump in one pass
      const drifted = validateSelfCalUpdate({
        before: { ...guess, fx: 3500, fy: 3500 },
        proposed: { ...guess, fx: 2800, fy: 2800 },
        nominalFx: 10137,
        width: 10137,
        height: 9600,
        focalIsGuess: true,
      })
      expect(drifted).toMatchObject({ ok: false, code: 'focal-nominal' })
      expect(drifted.reason).toMatch(/default-FOV guess/)
    })
  })
})

describe('validateSelfCalUpdate (fisheye)', () => {
  // GoPro-class 4000×3000, f ≈ 1700: the corner is ~84° off-axis.
  const fish = { fx: 1700, fy: 1700, cx: 2000, cy: 1500, fisheye: true, k1: 0, k2: 0, k3: 0, k4: 0 }
  const check = (proposed) =>
    validateSelfCalUpdate({
      before: fish,
      proposed: { ...fish, ...proposed },
      nominalFx: 1700,
      width: 4000,
      height: 3000,
    })

  it('accepts a realistic lens refined from the equidistant seed', () => {
    // Its Brown reading (k1 = 0.05 at r ≈ 1.5) would fail the radial-shift check.
    expect(check({ k1: 0.05, k2: -0.01 }).ok).toBe(true)
  })

  it('rejects a lens curve that folds before the corner', () => {
    expect(check({ k1: -0.45 })).toMatchObject({ ok: false, code: 'fisheye-fold' })
  })

  it('rejects a lens that moves the rim too far in one pass', () => {
    expect(check({ k1: 0.3 })).toMatchObject({ ok: false, code: 'fisheye-shift' })
  })
})
