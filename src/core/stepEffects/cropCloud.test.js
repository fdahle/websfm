// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cropCloudEffects as effects } from './cropCloud.js'
import { renderAll } from '../i18n/index.js'
import { CROP_CLOUD_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const cropCloudEffects = (s, project) => renderAll(effects(s, project))

describe('cropCloudEffects', () => {
  it('words the box and the live count', () => {
    const s = { ...CROP_CLOUD_DEFAULTS, minX: 0, maxX: 10, maxZ: 5 }
    const e = cropCloudEffects(s, { kept: 1200, total: 5000 })
    expect(e.box).toBe('X 0 – 10 · Y open · Z up to 5.')
    expect(e.keep).toBe('Keeps 1,200 of 5,000 points, inside the box.')
    expect(cropCloudEffects({ ...s, invert: true }, { kept: 1, total: 2, mesh: true }).keep).toBe(
      'Keeps 1 of 2 vertices, outside the box; a triangle stays when all three corners do.',
    )
    expect(cropCloudEffects({ ...s, minY: -2.5 }).box).toBe('X 0 – 10 · Y from -2.5 · Z up to 5.')
    expect(cropCloudEffects(s, { total: 3e7 }).keep).toBe(
      '30,000,000 points: too many to count live. The points inside the box are kept.',
    )
    expect(cropCloudEffects(s, { streamed: true }).keep).toMatch(/octree/)
    expect(cropCloudEffects({ ...s, invert: true }, { streamed: true }).keep).toMatch(/streamed cloud/)
  })
})
