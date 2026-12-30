// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { terrainEffects as effects, terrainShorts as shorts } from './terrain.js'
import { TERRAIN_DEFAULTS } from '../defaults.user.js'
import { SHORT_MAX } from './format.js'
import { renderAll } from '../i18n/index.js'

const terrainEffects = (s) => renderAll(effects(s))
const terrainShorts = (s) => renderAll(shorts(s))
const DEF = { ...TERRAIN_DEFAULTS, compression: 'deflate' }

describe('terrainEffects', () => {
  it('words each product and the files', () => {
    const e = terrainEffects(DEF)
    expect(e.slope).toBe('Steepness of every cell, in degrees.')
    expect(terrainEffects({ ...DEF, slopeUnits: 'percent' }).slope).toBe(
      'Steepness of every cell, in percent (rise / run × 100).',
    )
    expect(e.aspect).toBe('Off.')
    expect(e.hillshade).toBe('Shaded by a sun from 315° (north-west), 45° above the horizon.')
    expect(terrainEffects({ ...DEF, azimuth: 180 }).hillshade).toMatch(/from 180° \(south\)/)
    expect(terrainEffects({ ...DEF, azimuth: -45 }).hillshade).toMatch(/\(north-west\)/)
    expect(terrainEffects({ ...DEF, multidirectional: true }).hillshade).toBe(
      'Shaded by four suns 45° high, blended, so no slope disappears into shadow.',
    )
    expect(e.save).toBe('2 GeoTIFFs on the DEM’s grid and CRS, DEFLATE-compressed.')
    expect(terrainEffects({ ...DEF, products: ['aspect'], compression: 'none' }).save).toBe(
      '1 GeoTIFF on the DEM’s grid and CRS, uncompressed.',
    )
    expect(terrainEffects({ ...DEF, products: [] }).save).toMatch(/^Pick at least one/)
  })

  it('gives each step a short fact', () => {
    const sh = terrainShorts(DEF)
    expect(sh).toEqual({
      slope: 'degrees',
      aspect: 'off',
      hillshade: 'sun 315° · 45° high',
      save: '2 GeoTIFFs · DEFLATE',
    })
    expect(terrainShorts({ ...DEF, products: [], multidirectional: true })).toEqual({
      slope: 'off',
      aspect: 'off',
      hillshade: 'off',
      save: 'nothing to save',
    })
    const all = { ...DEF, products: ['slope', 'aspect', 'hillshade'], multidirectional: true, compression: 'none' }
    expect(terrainShorts(all).hillshade).toBe('4 suns · 45° high')
    expect(terrainShorts(all).save).toBe('3 GeoTIFFs')
    for (const v of Object.values(terrainShorts(all))) expect(v.length).toBeLessThanOrEqual(SHORT_MAX)
  })
})
