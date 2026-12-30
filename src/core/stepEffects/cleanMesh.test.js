// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { cleanMeshEffects as effects, cleanMeshShorts as shorts } from './cleanMesh.js'
import { CLEAN_MESH_DEFAULTS } from '../defaults.user.js'
import { SHORT_MAX } from './format.js'
import { renderAll } from '../i18n/index.js'

const cleanMeshEffects = (s, project) => renderAll(effects(s, project))
const cleanMeshShorts = (s) => renderAll(shorts(s))

describe('cleanMeshEffects', () => {
  it('words every step of the chain', () => {
    const e = cleanMeshEffects(CLEAN_MESH_DEFAULTS)
    expect(e.pieces).toMatch(/fewer than 0\.01 × the largest piece’s triangles, or fewer than 50/)
    expect(e.bridges).toMatch(/longer than 6 × the median edge/)
    expect(e.holes).toBe('Holes ringed by up to 64 edges are closed.')
    expect(cleanMeshEffects({ ...CLEAN_MESH_DEFAULTS, maxHoleEdges: 0 }, { textured: true }).holes).toMatch(
      /watertight; each patch takes the colour of the texture around it/,
    )
    expect(cleanMeshEffects({ ...CLEAN_MESH_DEFAULTS, methods: [] }).weld).toMatch(/^Off/)
  })

  it('gives each step a short fact, off when it is off', () => {
    const sh = cleanMeshShorts(CLEAN_MESH_DEFAULTS)
    expect(sh.pieces).toBe('< 0.01 × largest')
    expect(sh.bridges).toBe('> 6 × median edge')
    expect(sh.holes).toBe('≤ 64 edges')
    expect(cleanMeshShorts({ ...CLEAN_MESH_DEFAULTS, maxHoleEdges: 0 }).holes).toBe('watertight')
    expect(Object.values(cleanMeshShorts({ ...CLEAN_MESH_DEFAULTS, methods: [] }))).toEqual(Array(5).fill('off'))
    for (const v of Object.values(sh)) expect(v.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
