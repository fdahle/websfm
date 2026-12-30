// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  resolveDetectMaxDim,
  DETECT_RESOLUTION_BANDS,
  DETECT_CLOSE_RANGE_BANDS,
  resolveDetectKeypoints,
  detectSize,
  effectiveDimMode,
} from './detectResolution.js'
import {
  DETECT_SIFT_DEFAULTS,
  DETECT_SIFT_PRESETS,
  DETECT_SUPERPOINT_DEFAULTS,
  DETECT_SUPERPOINT_PRESETS,
  DETECT_DISK_DEFAULTS,
  DETECT_DISK_PRESETS,
  DETECT_ALIKED_DEFAULTS,
  DETECT_ALIKED_PRESETS,
} from '../defaults.user.js'
import { DETECT_TUNING } from '../tuning.js'

// The absolute maxDim each preset resolves to today (presets are deltas over the
// defaults; medium is the empty delta).
const absoluteMaxDim = (defaults, presets, preset) => ({ ...defaults, ...presets[preset] }).maxDim

describe('resolveDetectMaxDim — absolute mode', () => {
  // The default must be bit-identical to the pre-existing behaviour, or every
  // project's detector output moves the moment this module lands.
  it('passes maxDim through unchanged by default', () => {
    expect(resolveDetectMaxDim(10137, { maxDim: 2400 })).toMatchObject({ maxDim: 2400, mode: 'absolute' })
    expect(resolveDetectMaxDim(800, { maxDim: 2400 })).toMatchObject({ maxDim: 2400, mode: 'absolute' })
  })

  it('passes through when explicitly absolute', () => {
    expect(resolveDetectMaxDim(10137, { maxDim: 2400, maxDimMode: 'absolute' }).maxDim).toBe(2400)
  })
})

describe('resolveDetectMaxDim — auto mode', () => {
  const auto = (nativeMax, extra = {}) => resolveDetectMaxDim(nativeMax, { maxDim: 2400, maxDimMode: 'auto', ...extra })

  it('gives a film scan more resolution, up to the ceiling', () => {
    const r = auto(10137)
    expect(r.maxDim).toBe(DETECT_RESOLUTION_BANDS.sift.medium.ceilPx)
    expect(r.maxDim).toBeGreaterThan(2400)
    expect(r.reason).toMatch(/ceiling/)
  })

  it('leaves a mid-size DSLR frame near the old absolute value', () => {
    // The band is centred so the common case does not move much.
    expect(auto(6000).maxDim).toBe(2400)
  })

  it('floors small images rather than shrinking them further', () => {
    // 0.4 × 2000 = 800, which would be a pointless downscale of an already-small
    // image. The floor lifts it back to the absolute default, then the native size
    // caps it — so a small image is detected whole.
    const r = auto(2000)
    expect(r.maxDim).toBe(2000)
    expect(r.reason).toMatch(/full native/)
  })

  it('never upscales past the native size', () => {
    for (const n of [400, 900, 1500, 1600]) {
      expect(auto(n).maxDim).toBeLessThanOrEqual(n)
    }
  })

  it('is monotonic in native size', () => {
    let prev = 0
    for (const n of [500, 1000, 2000, 4000, 6000, 8000, 12000, 20000]) {
      const v = auto(n).maxDim
      expect(v).toBeGreaterThanOrEqual(prev)
      prev = v
    }
  })

  it('honours the preset band', () => {
    expect(auto(10137, { preset: 'low' }).maxDim).toBe(DETECT_RESOLUTION_BANDS.sift.low.ceilPx)
    expect(auto(10137, { preset: 'high' }).maxDim).toBe(DETECT_RESOLUTION_BANDS.sift.high.ceilPx)
    expect(auto(10137, { preset: 'low' }).maxDim).toBeLessThan(auto(10137, { preset: 'high' }).maxDim)
  })

  it('keeps SuperPoint well under the untiled ORT overflow size', () => {
    // DETECT_TUNING.spMaxUntiledInputPx is 16 MP (~4000×4000); a square input at the
    // ceiling must stay clear of it or a single untiled pass fails outright.
    for (const preset of ['low', 'medium', 'high']) {
      const ceil = DETECT_RESOLUTION_BANDS.superpoint[preset].ceilPx
      expect(ceil * ceil).toBeLessThan(16_000_000)
    }
  })

  it('is always tighter for SuperPoint than for SIFT', () => {
    for (const preset of ['low', 'medium', 'high']) {
      expect(auto(10137, { detector: 'superpoint', preset }).maxDim).toBeLessThan(
        auto(10137, { detector: 'sift', preset }).maxDim,
      )
    }
  })

  it('falls back to absolute when the native size is unknown', () => {
    for (const bad of [0, null, undefined, NaN, -1]) {
      const r = auto(bad)
      expect(r.maxDim).toBe(2400)
      expect(r.mode).toBe('absolute')
      expect(r.reason).toMatch(/native size unknown/)
    }
  })

  it('falls back to the medium band for an unknown detector or preset', () => {
    expect(auto(6000, { detector: 'nonesuch' }).maxDim).toBe(auto(6000).maxDim)
    expect(auto(6000, { preset: 'nonesuch' }).maxDim).toBe(auto(6000).maxDim)
  })

  it('reports an auditable reason', () => {
    expect(auto(6000).reason).toMatch(/40% of 6000px/)
  })
})

// This is the safety argument for the whole feature: switching a project to auto
// can only ADD detection resolution, never remove it. If it could remove it, the
// scale-relative gates would follow it downward and quietly loosen every
// threshold — a silent quality regression with no visible cause.
describe('auto is never worse than absolute', () => {
  const cases = [
    ['sift', DETECT_SIFT_DEFAULTS, DETECT_SIFT_PRESETS],
    ['superpoint', DETECT_SUPERPOINT_DEFAULTS, DETECT_SUPERPOINT_PRESETS],
    ['disk', DETECT_DISK_DEFAULTS, DETECT_DISK_PRESETS],
    ['aliked', DETECT_ALIKED_DEFAULTS, DETECT_ALIKED_PRESETS],
  ]

  it("pins each band floor to that preset's absolute default", () => {
    for (const [detector, defaults, presets] of cases) {
      for (const preset of ['low', 'medium', 'high']) {
        expect(DETECT_RESOLUTION_BANDS[detector][preset].floorPx).toBe(absoluteMaxDim(defaults, presets, preset))
      }
    }
  })

  it('resolves at least the absolute value at every image size', () => {
    const sizes = [640, 1200, 1600, 2000, 3000, 4000, 6000, 8000, 10137, 16000, 24000]
    for (const [detector, defaults, presets] of cases) {
      for (const preset of ['low', 'medium', 'high']) {
        const abs = absoluteMaxDim(defaults, presets, preset)
        for (const nativeMax of sizes) {
          const got = resolveDetectMaxDim(nativeMax, {
            maxDim: abs,
            maxDimMode: 'auto',
            detector,
            preset,
          }).maxDim
          // Capped at native: an image smaller than the absolute cap was already
          // being detected whole, so "no worse" means min(abs, nativeMax).
          expect(got).toBeGreaterThanOrEqual(Math.min(abs, nativeMax))
        }
      }
    }
  })
})

describe('DISK and ALIKED bands', () => {
  it('stay inside the untiled single-pass ceiling at every preset (4:3 frame)', () => {
    for (const [detector, limit] of [
      ['disk', DETECT_TUNING.diskMaxUntiledInputPx],
      ['aliked', DETECT_TUNING.alikedMaxUntiledInputPx],
    ]) {
      for (const preset of ['low', 'medium', 'high']) {
        const ceil = DETECT_RESOLUTION_BANDS[detector][preset].ceilPx
        expect(ceil * Math.round(ceil * 0.75)).toBeLessThanOrEqual(limit)
      }
    }
  })
})

describe('resolveDetectKeypoints — auto scales the SIFT cap with the detected area', () => {
  const auto = { maxDimMode: 'auto', maxKeypoints: 10000, detector: 'sift', preset: 'medium' }
  const capFor = (w, h) =>
    resolveDetectKeypoints(detectSize(w, h, resolveDetectMaxDim(Math.max(w, h), auto).maxDim), auto)

  it('leaves absolute mode and learned detectors at the configured cap', () => {
    expect(
      resolveDetectKeypoints({ width: 4000, height: 4000 }, { ...auto, maxDimMode: 'absolute' }).maxKeypoints,
    ).toBe(10000)
    expect(
      resolveDetectKeypoints({ width: 3000, height: 3000 }, { ...auto, detector: 'superpoint', maxKeypoints: 2048 })
        .maxKeypoints,
    ).toBe(2048)
  })

  it('never goes below the configured cap and stops at 4×', () => {
    expect(capFor(6000, 4000).maxKeypoints).toBe(10000) // 2400 × 1600: the reference frame
    expect(capFor(2000, 1500).maxKeypoints).toBe(10000) // native 3 MP: floor
    expect(capFor(9139, 9139).maxKeypoints).toBe(Math.round((10000 * 3656 * 3656) / (2400 * 1600))) // Casa Grande ≈ 34.8 k
    expect(capFor(11425, 11425).maxKeypoints).toBe(40000) // Iceland: 4000² = 16 MP → capped at 4×
    expect(capFor(11425, 11425).reason).toMatch(/capped at 4×/)
  })

  it('counts a 2 : 1 frame by its real area', () => {
    // Synthetic KH-9 block, 8214 × 4107 → detected 3286 × 1643 = 5.4 MP.
    const r = capFor(8214, 4107)
    expect(r.maxKeypoints).toBe(Math.round((10000 * 3286 * 1643) / (2400 * 1600)))
  })
})

describe('the close-range band (an object project)', () => {
  const auto = { maxDim: 2400, maxDimMode: 'auto', detector: 'sift', preset: 'medium' }
  const object = { ...auto, sceneType: 'object' }

  it('detects a 6,048 px close-range photo whole', () => {
    expect(resolveDetectMaxDim(6048, object).maxDim).toBe(6048)
    expect(resolveDetectMaxDim(6048, object).reason).toMatch(/full native resolution, close-range band/)
  })

  it('leaves the same photo at the general band in an aerial project', () => {
    expect(resolveDetectMaxDim(6048, { ...auto, sceneType: 'aerial' }).maxDim).toBe(2419)
    expect(resolveDetectMaxDim(6048, auto).maxDim).toBe(2419)
  })

  it('detects a 3,072 px photo whole and stops at 8,000 px', () => {
    expect(resolveDetectMaxDim(3072, object).maxDim).toBe(3072)
    expect(resolveDetectMaxDim(11425, object).maxDim).toBe(8000)
    expect(resolveDetectMaxDim(2000, object).maxDim).toBe(2000)
  })

  it('applies only to the medium preset and to SIFT', () => {
    // The high band (0.65 of native) as in an aerial project, not the close-range one.
    expect(resolveDetectMaxDim(9000, { ...object, preset: 'high' }).maxDim).toBe(5850)
    expect(resolveDetectMaxDim(6048, { ...object, detector: 'superpoint', maxDim: 1600 }).band.closeRange).toBe(false)
  })

  it('does nothing in absolute mode', () => {
    expect(resolveDetectMaxDim(6048, { ...object, maxDimMode: 'absolute' }).maxDim).toBe(2400)
  })

  it('scales the keypoint cap with the detected area, up to 4×', () => {
    const cap = (w, h) =>
      resolveDetectKeypoints(detectSize(w, h, resolveDetectMaxDim(Math.max(w, h), object).maxDim), {
        ...object,
        maxKeypoints: 10000,
      }).maxKeypoints
    expect(cap(6048, 4032)).toBe(40000) // 24 MP → capped at 4×
    expect(cap(3072, 2304)).toBe(Math.round((10000 * 3072 * 2304) / (2400 * 1600))) // 7 MP ≈ 18.4 k
    expect(cap(2000, 1500)).toBe(10000) // under the reference frame: the configured cap
  })

  it("pins each close-range floor to that preset's absolute default, as the general bands", () => {
    for (const [preset, band] of Object.entries(DETECT_CLOSE_RANGE_BANDS.sift))
      expect(band.floorPx).toBe(absoluteMaxDim(DETECT_SIFT_DEFAULTS, DETECT_SIFT_PRESETS, preset))
  })
})

describe("By project type (SIFT's default rule)", () => {
  const scene = (o) => ({ maxDim: 2400, maxKeypoints: 10000, maxDimMode: 'scene', detector: 'sift', ...o })

  it('is the SIFT default; the learned detectors keep a fixed size', () => {
    expect(DETECT_SIFT_DEFAULTS.maxDimMode).toBe('scene')
    for (const d of [DETECT_SUPERPOINT_DEFAULTS, DETECT_DISK_DEFAULTS, DETECT_ALIKED_DEFAULTS])
      expect(d.maxDimMode).toBe('absolute')
  })

  it('detects a 6,048 px photo in an object project whole (the close-range band)', () => {
    expect(effectiveDimMode(scene({ sceneType: 'object' }))).toBe('auto')
    expect(resolveDetectMaxDim(6048, scene({ sceneType: 'object' })).maxDim).toBe(6048)
  })

  it('keeps the fixed size in an aerial project or one of unknown type, at any photo size', () => {
    for (const sceneType of ['aerial', null, undefined]) {
      expect(effectiveDimMode(scene({ sceneType }))).toBe('absolute')
      for (const px of [2000, 6048, 7952, 11425])
        expect(resolveDetectMaxDim(px, scene({ sceneType })).maxDim).toBe(2400)
    }
  })

  it('keeps the fixed size where an object project has no close-range band (other presets, learned detectors)', () => {
    const high = scene({ sceneType: 'object', preset: 'high', maxDim: 4000 })
    expect(effectiveDimMode(high)).toBe('absolute')
    expect(resolveDetectMaxDim(9000, high).maxDim).toBe(4000)
    expect(effectiveDimMode(scene({ sceneType: 'object', detector: 'superpoint' }))).toBe('absolute')
  })

  it('keeps the keypoint cap fixed in an aerial project and scales it in an object one', () => {
    const big = detectSize(7952, 5304, 7952)
    expect(resolveDetectKeypoints(big, scene({ sceneType: 'aerial' })).maxKeypoints).toBe(10000)
    expect(resolveDetectKeypoints(big, scene({ sceneType: 'object' })).maxKeypoints).toBe(40000)
  })

  it('leaves an explicit choice alone', () => {
    expect(effectiveDimMode({ maxDimMode: 'auto', sceneType: 'aerial' })).toBe('auto')
    expect(effectiveDimMode({ maxDimMode: 'absolute', sceneType: 'object' })).toBe('absolute')
    expect(effectiveDimMode({})).toBe('absolute')
  })
})
