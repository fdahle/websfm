// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { smoothMeshEffects as effects, smoothMeshShorts as shorts } from './smoothMesh.js'
import { renderAll } from '../i18n/index.js'
import { SMOOTH_MESH_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const smoothMeshEffects = (s, project) => renderAll(effects(s, project))

describe('smoothMeshEffects', () => {
  it('words the passes and weights', () => {
    expect(smoothMeshEffects(SMOOTH_MESH_DEFAULTS, { triangles: 1000 }).smooth).toMatch(
      /^10 passes over the 1,000 triangles, each smoothing \(λ 0\.5\) then re-inflating \(μ -0\.53\).*boundary stays/,
    )
    expect(smoothMeshEffects({ ...SMOOTH_MESH_DEFAULTS, mu: -0.2 }).smooth).toMatch(/^μ must be more negative/)
    expect(
      smoothMeshEffects({ iterations: 1, lambda: 0.25, mu: -0.3, fixBoundary: false }, { triangles: 1 }).smooth,
    ).toBe(
      '1 pass over the 1 triangle, each smoothing (λ 0.25) then re-inflating (μ -0.3) so the surface does not shrink.',
    )
    expect(renderAll(shorts({ iterations: 1, lambda: 0.5, mu: -0.53 })).smooth).toBe('1 pass · λ 0.5 · μ -0.53')
  })
})
