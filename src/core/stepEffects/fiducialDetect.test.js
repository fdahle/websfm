// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fiducialDetectEffects as effects, fiducialDetectShorts as shorts } from './fiducialDetect.js'
import { renderAll } from '../i18n/index.js'
import { FIDUCIAL_SPOT_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const fiducialDetectEffects = (s, project) => renderAll(effects(s, project))
const fiducialDetectShorts = (s, project) => renderAll(shorts(s, project))

describe('fiducialDetectEffects', () => {
  it('words the search, matching and storage', () => {
    const e = fiducialDetectEffects(FIDUCIAL_SPOT_DEFAULTS, { images: 3 })
    expect(e.search).toMatch(/^3 images are searched at the four corners of the film frame/)
    expect(fiducialDetectEffects(FIDUCIAL_SPOT_DEFAULTS, { images: 1 }).search).toMatch(/^1 image is searched/)
    expect(fiducialDetectEffects(FIDUCIAL_SPOT_DEFAULTS).search).toMatch(/^No images/)
    expect(fiducialDetectEffects({ ...FIDUCIAL_SPOT_DEFAULTS, family: 'frame' }).match).toMatch(/^Not used/)
    expect(fiducialDetectEffects({ ...FIDUCIAL_SPOT_DEFAULTS, overwrite: true }).store).toBe(
      'Existing detections are replaced.',
    )
    expect(fiducialDetectEffects({ ...FIDUCIAL_SPOT_DEFAULTS, generateMasks: true }).store).toMatch(/background mask/)
  })

  it('says Generic is checked against the flight, and the other types use tolerance and polarity', () => {
    expect(fiducialDetectEffects(FIDUCIAL_SPOT_DEFAULTS, { images: 3 }).search).toMatch(/flight/)
    const right = fiducialDetectEffects(
      { ...FIDUCIAL_SPOT_DEFAULTS, family: 'right-angle', polarity: 'dark' },
      { images: 3 },
    )
    expect(right.search).toMatch(/at 50 % tolerance/)
    expect(right.match).toBe('Polarity: marks darker than the film.')
  })
})

describe('fiducialDetectShorts', () => {
  it('names the slots, the matching and the storage briefly', () => {
    const s = fiducialDetectShorts(
      { ...FIDUCIAL_SPOT_DEFAULTS, positions: 'corners+sides', generateMasks: true },
      { images: 84 },
    )
    expect(s).toEqual({
      search: '84 images · corners + edges',
      match: 'learned per flight',
      store: 'keep accepted · mask',
    })
    expect(fiducialDetectShorts({ ...FIDUCIAL_SPOT_DEFAULTS, family: 'frame' }).search).toBe('no images')
  })
})
