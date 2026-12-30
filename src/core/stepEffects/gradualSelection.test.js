// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { gradualSelectionEffects as effects } from './gradualSelection.js'
import { renderAll } from '../i18n/index.js'

// In English, as the dialog shows them.
const gradualSelectionEffects = (s, project) => renderAll(effects(s, project))

describe('gradualSelectionEffects', () => {
  it('words the selection while statistics load and after', () => {
    expect(gradualSelectionEffects({ metric: 'error', threshold: 3 }).select).toMatch(/^Computing/)
    const e = gradualSelectionEffects({ metric: 'track', threshold: 3 }, { selected: 100, total: 1000 })
    expect(e.select).toBe('100 points seen in fewer than 3 views are selected; 900 remain.')
    expect(gradualSelectionEffects({ metric: 'error', threshold: 3 }, { selected: 1, total: 30 }).select).toBe(
      '1 point with a reprojection error above 3 px is selected; 29 remain.',
    )
    expect(gradualSelectionEffects({ metric: 'angle', threshold: 2 }, { selected: 998, total: 1000 }).refine).toMatch(
      /^Too few points/,
    )
    expect(gradualSelectionEffects({ metric: 'angle', threshold: 1.5 }, { selected: 2, total: 1000 }).select).toBe(
      '2 points with a triangulation angle below 1.5° are selected; 998 remain.',
    )
    expect(gradualSelectionEffects({ metric: 'error', threshold: 3 }, { error: 'worker failed' }).select).toBe(
      'worker failed',
    )
  })
})
