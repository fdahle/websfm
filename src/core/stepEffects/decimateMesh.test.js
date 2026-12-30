// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { decimateMeshEffects as effects } from './decimateMesh.js'
import { renderAll } from '../i18n/index.js'
import { DECIMATE_MESH_DEFAULTS } from '../defaults.user.js'

// In English, as the dialog shows them.
const decimateMeshEffects = (s, project) => renderAll(effects(s, project))

describe('decimateMeshEffects', () => {
  it('words the reduction', () => {
    expect(decimateMeshEffects(DECIMATE_MESH_DEFAULTS, { triangles: 2e6, target: 5e5 }).collapse).toMatch(
      /^2,000,000 → about 500,000 triangles \(25 %\).*boundary is kept/,
    )
    expect(decimateMeshEffects(DECIMATE_MESH_DEFAULTS, { triangles: 100, target: 100 }).collapse).toMatch(
      /^The target must be below/,
    )
    expect(
      decimateMeshEffects({ ...DECIMATE_MESH_DEFAULTS, preserveBoundary: false }, { triangles: 3000, target: 1000 })
        .collapse,
    ).toBe('3,000 → about 1,000 triangles (33 %), collapsing edges where the surface is flattest first.')
  })
})
