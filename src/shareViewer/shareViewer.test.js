// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { SHARE_TEXT, pickLanguage, words } from './text.js'
import { heightAt } from './heights.js'
import { TILE, heightGridPlan, lonLatToTile, packHeights, tileToLonLat } from '../core/products/webTiles.js'

describe('the page’s words', () => {
  it('says the same things in every language', () => {
    const keys = Object.keys(SHARE_TEXT.en).sort()
    for (const [lang, text] of Object.entries(SHARE_TEXT)) {
      expect(Object.keys(text).sort(), lang).toEqual(keys)
      for (const k of keys) expect(text[k].includes('{v}'), `${lang}.${k}`).toBe(SHARE_TEXT.en[k].includes('{v}'))
    }
  })
  it('takes the reader’s first language it speaks', () => {
    expect(pickLanguage(['fr-FR', 'de-CH', 'en'])).toBe('de')
    expect(pickLanguage(['fr'])).toBe('en')
    expect(pickLanguage(undefined)).toBe('en')
  })
  it('writes lengths and areas in readable units', () => {
    const w = words('en')
    expect(w.length(12.3456)).toBe('12.35 m')
    expect(w.length(12345)).toBe('12.35 km')
    expect(w.length(1.5, 'model units')).toBe('1.5 model units')
    expect(w.area(25_000)).toBe('25,000 m² (2.5 ha)')
    expect(words('de').length(12.3456)).toBe('12,35 m')
    expect(w.cell(0.021)).toBe('2.1\u00a0cm') // never broken over two lines
  })
})

describe('the height under the cursor', () => {
  // A plane rising to the east, on the grid the export writes.
  const page = (bbox) => {
    const plan = heightGridPlan(bbox, { maxZoom: 22, side: 200 })
    const z = new Float32Array(plan.width * plan.height)
    for (let r = 0; r < plan.height; r++) for (let c = 0; c < plan.width; c++) z[r * plan.width + c] = 100 + c * 0.5
    z[0] = NaN // north-west corner
    const { data, min, step } = packHeights(z)
    return { grid: { ...plan, min, step }, data }
  }
  const lonOf = (grid, c) => tileToLonLat((grid.x0 + c + 0.5) / TILE, 0, grid.zoom)[0]

  for (const [where, bbox] of [
    ['inland', [8, 50, 8.002, 50.001]],
    ['over the 180° meridian', [179.999, -17.001, 180.001, -17]],
  ])
    it(`is the grid's own, ${where}`, () => {
      const { grid, data } = page(bbox)
      expect(Math.max(grid.width, grid.height)).toBeLessThanOrEqual(200)
      const lat = (bbox[1] + bbox[3]) / 2
      for (const c of [1, Math.floor(grid.width / 2), grid.width - 1]) {
        let lon = lonOf(grid, c)
        if (lon > 180) lon -= 360 // as a map gives it
        expect(heightAt(grid, data, lon, lat)).toBeCloseTo(100 + c * 0.5, 2)
      }
      expect(heightAt(grid, data, lonOf(grid, -1), lat)).toBeNull()
      expect(heightAt(grid, data, lonOf(grid, grid.width), lat)).toBeNull()
      expect(heightAt(grid, data, lonOf(grid, 5), bbox[3] + 0.01)).toBeNull()
    })

  it('is none where the DEM has none', () => {
    const { grid, data } = page([8, 50, 8.002, 50.001])
    const [, lat] = tileToLonLat(0, (grid.y0 + 0.5) / TILE, grid.zoom)
    expect(Math.floor(lonLatToTile(8, lat, grid.zoom)[1] * TILE)).toBe(grid.y0)
    expect(heightAt(grid, data, lonOf(grid, 0), lat)).toBeNull()
    expect(heightAt(grid, data, lonOf(grid, 1), lat)).not.toBeNull()
  })
})
