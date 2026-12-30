// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { textureEffects as effects, textureShorts as shorts } from './texture.js'
import { TEXTURE_DEFAULTS } from '../defaults.user.js'
import { SHORT_MAX } from './format.js'
import { renderAll } from '../i18n/index.js'

const textureEffects = (s, p) => renderAll(effects(s, p))
const textureShorts = (s, p) => renderAll(shorts(s, p))
const project = { triangles: 300000, cameras: 42 }

describe('textureEffects', () => {
  it('follows visibility, selection, packing and levelling', () => {
    const e = textureEffects(TEXTURE_DEFAULTS, project)
    expect(e.visibility).toBe(
      'Each of the 300,000 triangles is checked against the 42 photos for which see it, not hidden behind ' +
        'something nearer, leaving masked pixels out.',
    )
    expect(
      textureEffects({ ...TEXTURE_DEFAULTS, useMasks: false, photoConsistency: true }, project).visibility,
    ).toMatch(/something nearer; a photo that saw something else there than the others is dropped for it\.$/)
    expect(e.selection).toBe(
      'Each triangle takes the photo that sees it largest and sharpest, kept the same across neighbours with a ' +
        'seam penalty of 0.5; triangles no photo sees are given a flat colour.',
    )
    expect(textureEffects({ ...TEXTURE_DEFAULTS, smoothness: 0, unseen: 'remove' }, project).selection).toMatch(
      /seam penalty of 0 \(every triangle on its own\); triangles no photo sees are left out\.$/,
    )
    expect(e.atlas).toBe(
      'Cut out at the photos’ native resolution onto pages of 4,096 × 4,096 px, at most 8 pages; when they do ' +
        'not fit, the resolution is lowered until they do.',
    )
    expect(textureEffects({ ...TEXTURE_DEFAULTS, maxScale: 0.25, maxPages: 1 }, project).atlas).toMatch(
      /^Cut out at a quarter of the photos’ resolution .* at most 1 page;/,
    )
    expect(textureEffects({ ...TEXTURE_DEFAULTS, maxScale: 2 }, project).atlas).toMatch(/^Cut out at 2× resolution/)
    expect(e.colour).toMatch(/^Exposure and white balance are matched/)
    expect(textureEffects({ ...TEXTURE_DEFAULTS, levelColours: false }).colour).toMatch(/^Off/)
    expect(textureEffects(TEXTURE_DEFAULTS).visibility).toMatch(/^Build the sparse model first/)
  })

  it('gives each step a short fact', () => {
    expect(textureShorts(TEXTURE_DEFAULTS, project)).toEqual({
      visibility: '42 photos · masks',
      selection: 'seam penalty 0.5',
      atlas: 'native res · ≤ 8 pages',
      colour: 'levelled',
    })
    const s = textureShorts({ ...TEXTURE_DEFAULTS, maxScale: 0.5, maxPages: 1, levelColours: false }, { cameras: 0 })
    expect(s).toEqual({
      visibility: 'no cameras',
      selection: 'seam penalty 0.5',
      atlas: '½ res · ≤ 1 page',
      colour: 'off',
    })
    for (const v of Object.values(textureShorts({ ...TEXTURE_DEFAULTS, maxPages: 64 }, { cameras: 12345 })))
      expect(v.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
