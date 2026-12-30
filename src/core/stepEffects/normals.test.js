// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { normalsEffects as effects } from './normals.js'
import { renderAll } from '../i18n/index.js'
import { NORMALS_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const normalsEffects = (s, project) => renderAll(effects(s, project))

describe('normalsEffects', () => {
  it('words the fit and the resolved orientation', () => {
    const e = normalsEffects(NORMALS_DEFAULTS, { count: 2000, orient: 'cameras' })
    expect(e.fit).toMatch(/^Each of the 2,000 points .* its 16 nearest neighbours/)
    expect(e.orient).toMatch(/^Automatic: Each normal is turned to face the nearest camera/)
    expect(normalsEffects({ ...NORMALS_DEFAULTS, orient: 'up' }, { orient: 'up' }).orient).toMatch(
      /^Each normal .* upward/,
    )
    expect(normalsEffects({ ...NORMALS_DEFAULTS, k: 8 }, { count: 1, orient: 'existing' })).toEqual({
      fit: 'Each of the 1 point gets the normal of a plane fitted to its 8 nearest neighbours.',
      orient:
        'Automatic: Each normal keeps the side the cloud’s existing normals face; only the direction is re-estimated.',
    })
  })
})
