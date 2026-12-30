// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  focalIsMeasured,
  registrationRadialTerms,
  registrationTerms,
  stagedSelfCalTerms,
  stagedSelfCalDeferred,
  SELF_CAL_BASE_TERMS,
  SELF_CAL_STAGE_DEFAULTS,
  distortionIdentifiable,
  withoutDistortionTerms,
} from './selfCalSchedule.js'

describe('stagedSelfCalTerms', () => {
  it('solves only the base f,k1 on a thin model', () => {
    expect(stagedSelfCalTerms({ nCams: 6, nObs: 5000 })).toBe(SELF_CAL_BASE_TERMS)
  })

  it('adds k2 once cams ≥ 8 and obs ≥ 10k', () => {
    expect(stagedSelfCalTerms({ nCams: 8, nObs: 10_000 })).toBe('f,k1,k2')
    expect(stagedSelfCalTerms({ nCams: 8, nObs: 9_000 })).toBe('f,k1') // obs gate not cleared
  })

  it('adds principal point at cams ≥ 10', () => {
    expect(stagedSelfCalTerms({ nCams: 10, nObs: 12_000 })).toBe('f,cxcy,p,k1,k2')
  })

  it('unlocks k2 and k3 on few dense frames, never the principal point', () => {
    // Four satellite frames, 64,600 observations: about 16,000 a frame.
    expect(stagedSelfCalTerms({ nCams: 4, nObs: 64_600 })).toBe('f,k1,k2,k3')
    // The observation totals still apply: 4 dense frames with 24,000 obs reach k2, not k3.
    expect(stagedSelfCalTerms({ nCams: 4, nObs: 24_000 })).toBe('f,k1,k2')
    // Sparse frames stay on the camera gates.
    expect(stagedSelfCalTerms({ nCams: 6, nObs: 12_000 })).toBe('f,k1')
    // Below the identifiability floor of three cameras nothing unlocks.
    expect(stagedSelfCalTerms({ nCams: 2, nObs: 64_600 })).toBe('f,k1')
    expect(stagedSelfCalDeferred({ nCams: 4, nObs: 64_600 }).join(' ')).not.toMatch(/k2|k3/)
  })

  it('unlocks the full bag on a large, well-observed model', () => {
    expect(stagedSelfCalTerms({ nCams: 20, nObs: 30_000 })).toBe('f,cxcy,p,k1,k2,k3')
  })

  it('reports what is deferred and why', () => {
    const deferred = stagedSelfCalDeferred({ nCams: 6, nObs: 5000 })
    expect(deferred.join(' ')).toMatch(/cx,cy/)
    expect(deferred.join(' ')).toMatch(/k2/)
    expect(deferred.join(' ')).toMatch(/k3/)
    expect(stagedSelfCalDeferred({ nCams: 20, nObs: 30_000 })).toHaveLength(0)
  })

  it('adds k4 on a four-term fisheye only after a pass that refined k3', () => {
    const big = { nCams: 104, nObs: 36_000 }
    // A pinhole (Brown residual) or two-term lens has no k4: never staged or reported.
    expect(stagedSelfCalTerms({ ...big, k3Settled: true })).toBe('f,cxcy,p,k1,k2,k3')
    expect(stagedSelfCalTerms({ ...big, lensTerms: 2, k3Settled: true })).toBe('f,cxcy,p,k1,k2,k3')
    expect(stagedSelfCalDeferred({ ...big, lensTerms: 2 })).toHaveLength(0)
    // Four terms: the first pass that unlocks k3 holds k4 back …
    expect(stagedSelfCalTerms({ ...big, lensTerms: 4 })).toBe('f,cxcy,p,k1,k2,k3')
    expect(stagedSelfCalDeferred({ ...big, lensTerms: 4 }).join(' ')).toMatch(
      /k4 \(waits for a pass that has refined k3\)/,
    )
    // … the next one adds it.
    expect(stagedSelfCalTerms({ ...big, lensTerms: 4, k3Settled: true })).toBe('f,cxcy,p,k1,k2,k3,k4')
    expect(stagedSelfCalDeferred({ ...big, lensTerms: 4, k3Settled: true })).toHaveLength(0)
    // Below the gates k4 waits with k3.
    expect(stagedSelfCalTerms({ nCams: 15, nObs: 40_000, lensTerms: 4, k3Settled: true })).toBe('f,cxcy,p,k1,k2')
    expect(stagedSelfCalDeferred({ nCams: 15, nObs: 40_000, lensTerms: 4 }).join(' ')).toMatch(/k4 \(needs ≥20 cams/)
  })
})

describe('distortionIdentifiable', () => {
  // The 2026-07-24 CA…V run: 5 cameras (clear of the old nCams<3 floor) but
  // 715 ×2-view / 83 ×3-view / 0 ×4+-view tracks, and k1 flipped sign between passes.
  const tmaRun = { nCams: 5, nTracks: 798, nMultiViewTracks: 83 }

  it('blocks distortion on a 2-view-dominated model that camera count would have passed', () => {
    const r = distortionIdentifiable(tmaRun)
    expect(r.ok).toBe(false)
    expect(r.scope).toBe('distortion')
    expect(r.reason).toMatch(/≥3 views/)
  })

  it('keeps refining focal when only distortion is unidentifiable', () => {
    expect(withoutDistortionTerms('f,k1')).toBe('f')
    expect(withoutDistortionTerms('f,cxcy,k1,k2,k3')).toBe('f,cxcy')
    expect(withoutDistortionTerms('f,cxcy,k1,k2,k3,k4')).toBe('f,cxcy')
    expect(withoutDistortionTerms('f,cxcy,p,k1,k2')).toBe('f,cxcy') // the decentring terms go with the radial ones
    expect(withoutDistortionTerms('k1')).toBe('none')
  })

  it('blocks everything below the camera floor (unchanged 2-camera behaviour)', () => {
    const r = distortionIdentifiable({ nCams: 2, nTracks: 500, nMultiViewTracks: 400 })
    expect(r).toMatchObject({ ok: false, scope: 'all' })
  })

  it('allows distortion once enough tracks span 3+ views', () => {
    expect(distortionIdentifiable({ nCams: 5, nTracks: 800, nMultiViewTracks: 120 }).ok).toBe(true)
  })

  it('allows it on a large model whose multi-view SHARE is low but count is high', () => {
    // 8% share, but 4000 constraining tracks in absolute terms.
    expect(distortionIdentifiable({ nCams: 40, nTracks: 50_000, nMultiViewTracks: 4000 }).ok).toBe(true)
  })

  it('does not divide by zero on an empty model', () => {
    expect(distortionIdentifiable({ nCams: 5, nTracks: 0, nMultiViewTracks: 0 }).ok).toBe(false)
  })
})

describe('focalIsMeasured', () => {
  it('trusts the metadata and the sensor table, not a field-of-view guess', () => {
    expect(focalIsMeasured('focal 8.8mm (sensor width 13.2mm)')).toBe(true)
    expect(focalIsMeasured('EXIF 35mm-equivalent focal')).toBe(true)
    expect(focalIsMeasured('sensor table (focal in px)')).toBe(true)
    expect(focalIsMeasured('default FOV (no focal length in metadata)')).toBe(false)
    expect(focalIsMeasured('default FOV (no focal length in metadata), refined from 40 pairs to 3100px')).toBe(false)
    expect(focalIsMeasured(undefined)).toBe(false)
  })
})

describe('registrationTerms', () => {
  it('holds a measured focal and keeps the lens terms', () => {
    expect(registrationTerms('f,k1', { holdFocal: true })).toBe('k1')
    expect(registrationTerms('f,cxcy,p,k1,k2', { holdFocal: true })).toBe('cxcy,p,k1,k2')
    expect(registrationTerms('f', { holdFocal: true })).toBe('none')
    expect(registrationTerms('none', { holdFocal: true })).toBe('none')
  })
  it('leaves the terms alone when the focal is not held', () => {
    expect(registrationTerms('f,k1')).toBe('f,k1')
    expect(registrationTerms('f,k1', { holdFocal: false })).toBe('f,k1')
  })
})

describe('registrationRadialTerms', () => {
  const big = { nCams: 50, nObs: 100_000 }
  it('adds k2, then k3, only up to the limit asked for', () => {
    expect(registrationRadialTerms('f,k1', big, 'k1')).toBe('f,k1')
    expect(registrationRadialTerms('f,k1', big, 'k2')).toBe('f,k1,k2')
    expect(registrationRadialTerms('f,k1', big, 'k3')).toBe('f,k1,k2,k3')
  })
  it('adds each term at the gates the post-filter passes use, never ahead of them', () => {
    const c = SELF_CAL_STAGE_DEFAULTS
    // Under the k2 gate: k1 alone, whatever the limit.
    expect(registrationRadialTerms('f,k1', { nCams: c.k2MinCams - 1, nObs: 5_000 }, 'k3')).toBe('f,k1')
    // Past k2's gate, short of k3's: k2 only.
    expect(registrationRadialTerms('f,k1', { nCams: c.k3MinCams - 1, nObs: c.k2MinObs }, 'k3')).toBe('f,k1,k2')
    // The same counts give the same radial terms as the post-filter schedule.
    for (const n of [
      { nCams: 6, nObs: 3_000 },
      { nCams: 12, nObs: 20_000 },
      { nCams: 40, nObs: 60_000 },
    ]) {
      const radial = (m) => m.split(',').filter((t) => /^k[1-3]$/.test(t))
      expect(radial(registrationRadialTerms('f,k1', n, 'k3'))).toEqual(radial(stagedSelfCalTerms(n)))
    }
  })
  it('leaves a mode without k1 alone', () => {
    expect(registrationRadialTerms('f', big, 'k3')).toBe('f')
    expect(registrationRadialTerms('none', big, 'k3')).toBe('none')
  })
  it('works on a held-focal mode and adds no principal point or decentring', () => {
    expect(registrationRadialTerms('k1', big, 'k3')).toBe('k1,k2,k3')
    expect(registrationRadialTerms('f,k1', big, 'k3')).not.toMatch(/cxcy|(^|,)p(,|$)/)
  })
})
