// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { detectFeaturesEffects as effects, detectFeaturesShorts as shorts } from './detectFeatures.js'
import { SHORT_MAX } from './format.js'
import { renderAll } from '../i18n/index.js'
import { planDetection } from '../features/detectPlan.js'

// In English, as the dialog shows them.
const detectFeaturesEffects = (s, project) => renderAll(effects(s, project))
const detectFeaturesShorts = (s, project) => renderAll(shorts(s, project))

const SIFT = { maxDim: 2400, maxDimMode: 'absolute', tiling: 'off', faintRetry: true, maxKeypoints: 8000 }
const photos = [
  { width: 6000, height: 4000 },
  { width: 2000, height: 1500 },
]

describe('detectFeaturesEffects', () => {
  it('says how many photos are reduced, to what, and the largest', () => {
    const plan = planDetection(photos, SIFT)
    const e = detectFeaturesEffects(SIFT, { plan })
    expect(e.resize).toBe(
      '1 of 2 images are reduced before detection, to 2,000–2,400 px on the long side. ' +
        'Largest: 6,000×4,000 → 2,400×1,600 (40 %).',
    )
    expect(e.tile).toMatch(/^Off/)
    // One pass: the faint retry applies; with tiles it does not.
    expect(e.detect).toMatch(/detected again at half the threshold/)
    expect(e.keep).toBe('At most 8,000 keypoints per image are kept, largest features first.')
  })

  it('names the tiles and ranks the keypoints over the whole image when tiling cuts', () => {
    const s = { ...SIFT, maxDim: 6000, tiling: 'manual', tileSize: 1024 }
    const plan = planDetection(photos, s)
    const e = detectFeaturesEffects(s, { plan })
    expect(e.tile).toMatch(/^2 of 2 images are split into tiles of 1,024 px — the largest into \d+×\d+\./)
    expect(e.detect).toBe('SIFT keeps blobs whose contrast clears the threshold, once per image.')
    expect(e.keep).toMatch(/ranked over the whole image across all tiles\.$/)
  })

  it('says when tiling has nothing to cut, and a learned detector by name', () => {
    const s = { ...SIFT, tiling: 'manual', tileSize: 4096 }
    const e = detectFeaturesEffects(s, { plan: planDetection(photos, s), learned: 'ALIKED' })
    expect(e.tile).toMatch(/^No effect at this resolution: the largest detection image \(2,400 px\)/)
    expect(e.detect).toBe('ALIKED uses its learned score threshold — nothing to tune here.')
    expect(e.keep).toMatch(/^The 8,000 highest-scoring keypoints/)
  })

  it('adds the band the size follows', () => {
    const plan = planDetection(photos, SIFT)
    expect(detectFeaturesEffects(SIFT, { plan, band: { scene: 'other' } }).resize).toMatch(
      /By project type: one size for every image outside an object project\.$/,
    )
    const scaled = { fraction: 0.5, floorPx: 2400, ceilPx: 4800, closeRange: false }
    expect(detectFeaturesEffects(SIFT, { plan, band: scaled }).resize).toMatch(
      /Scaled: 50 % of each image's long side, 2,400–4,800 px\.$/,
    )
  })

  it('says nothing about sizes before a photo has one', () => {
    expect(detectFeaturesEffects(SIFT, { plan: null }).resize).toBe('')
  })
})

describe('detectFeaturesShorts', () => {
  it('describes the largest photo in a few words', () => {
    const s = { ...SIFT, tiling: 'manual', tileSize: 1024 }
    const e = detectFeaturesShorts(s, { plan: planDetection(photos, s) })
    expect(e).toMatchObject({ resize: '2,400×1,600 resized', detect: 'SIFT', keep: '≤ 8,000 keypoints' })
    expect(e.tile).toMatch(/^\d+×\d+ tiles$/)
    expect(detectFeaturesShorts(SIFT, { plan: planDetection([{ width: 800, height: 600 }], SIFT) })).toMatchObject({
      resize: 'not resized',
      tile: 'one pass',
    })
    for (const v of Object.values(e)) expect(v.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
