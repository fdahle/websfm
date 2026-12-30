// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cloudDistanceEffects as effects } from './cloudDistance.js'
import { renderAll } from '../i18n/index.js'
import { DISTANCE_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const cloudDistanceEffects = (s, project) => renderAll(effects(s, project))

describe('cloudDistanceEffects', () => {
  it('words the reference, the limit and the sign', () => {
    const e = cloudDistanceEffects(DISTANCE_DEFAULTS, { count: 10, mesh: true, signable: true })
    expect(e.nearest).toBe('Each of the 10 points gets its distance to the nearest triangle of the mesh.')
    expect(e.sign).toMatch(/^Positive above/)
    const far = cloudDistanceEffects({ ...DISTANCE_DEFAULTS, maxDistance: 2 }, { unit: 'm' })
    expect(far.nearest).toMatch(/nearest reference point; farther than 2 m it gets none/)
    expect(far.sign).toMatch(/^Unsigned/)
    expect(cloudDistanceEffects({ maxDistance: 0.125, signed: false }, { count: 1, signable: true })).toEqual({
      nearest:
        'Each of the 1 point gets its distance to the nearest reference point; farther than 0.125 units it gets none (grey).',
      sign: 'Off: distances are unsigned.',
    })
  })
})
