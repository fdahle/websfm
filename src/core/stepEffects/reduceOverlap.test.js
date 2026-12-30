// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { reduceOverlapEffects as effects } from './reduceOverlap.js'
import { renderAll } from '../i18n/index.js'

// In English, as the dialog shows them.
const reduceOverlapEffects = (s, project) => renderAll(effects(s, project))

const s = { maxAngle: 60, coverage: 3 }

describe('reduceOverlapEffects', () => {
  it('says what is kept and disabled', () => {
    const e = reduceOverlapEffects(s, { enabled: 347, disabled: 2, points: 20000, kept: 120 })
    expect(e.visibility).toContain('20,000 tie points')
    expect(e.visibility).toContain('60°')
    expect(e.coverage).toContain('Keeps 120 of the 347 enabled photos')
    expect(e.coverage).toContain('227 photos are disabled')
    expect(e.coverage).toContain('2 photos already disabled stay so')
    expect(reduceOverlapEffects({ maxAngle: 45, coverage: 1 }, { enabled: 2, points: 1, kept: 1 })).toEqual({
      visibility:
        "1 tie point stands in for the surface; a photo sees one that is in its frame and within 45° of the direction the point's own photos see it from.",
      coverage:
        'Keeps 1 of the 2 enabled photos, so every point stays in at least 1 photo (or all that see it); 1 photo is disabled.',
    })
  })

  it('says when nothing goes, while it counts, and without a model', () => {
    expect(reduceOverlapEffects(s, { enabled: 10, points: 50, kept: 10 }).coverage).toContain('none is disabled')
    expect(reduceOverlapEffects(s, { enabled: 10, points: 50 }).coverage).toBe('Counting…')
    expect(reduceOverlapEffects(s, {}).coverage).toContain('Build the sparse model first')
  })
})
