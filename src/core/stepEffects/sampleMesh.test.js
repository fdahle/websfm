// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { sampleMeshEffects } from './sampleMesh.js'
import { SAMPLE_MESH_DEFAULTS } from '../defaults.user.js'
import { render } from '../i18n/index.js'

describe('sampleMeshEffects', () => {
  it('words the sample count', () => {
    const { sample } = sampleMeshEffects(SAMPLE_MESH_DEFAULTS, { triangles: 2 })
    expect(render(sample)).toMatch(/^1,000,000 points, spread by area over the 2 triangles/)
    expect(render(sample, 'de')).toMatch(/^1\.000\.000 Punkte, nach Fläche über 2 Dreiecke verteilt/)
    expect(render(sampleMeshEffects({ count: 1 }, { triangles: 1 }).sample)).toMatch(/^1 point, .* the 1 triangle,/)
  })
})
