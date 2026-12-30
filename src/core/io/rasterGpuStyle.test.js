// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { parse, ColorType, newParsingContext } from 'ol/expr/expression.js'
import { gpuRasterStyle, safeStretchRange } from './rasterGpuStyle.js'

it.each([
  { bands: 1, bitsPerSample: 16, style: { mode: 'gray', ranges: [[1000, 3000]] } },
  { bands: 1, kind: 'dem', zMin: 0, zMax: 100, rawNodata: -9999 },
  {
    bands: 6,
    style: {
      mode: 'rgb',
      bandR: 3,
      bandG: 4,
      bandB: 5,
      ranges: [
        [0, 3000],
        [0, 3000],
        [0, 3000],
      ],
    },
  },
  { bands: 6, style: { mode: 'index', bandA: 4, bandB2: 2 } },
  { bands: 4, kind: 'ortho', photometric: 2, alphaBand: 3 },
  { bands: 1, kind: 'dem', demRelief: { ramp: 'turbo', min: 0, max: 300, hillshade: true, gsd: 1 } },
  { bands: 1, kind: 'dem', demRelief: { ramp: 'viridis', min: 5, max: 5, hillshade: false } },
])('produces a valid OpenLayers color expression for %j', (meta) => {
  expect(() => parse(gpuRasterStyle(meta).color, ColorType, newParsingContext())).not.toThrow()
})

it('a computed orthophoto reads its alpha band: transparent cells are nodata, partial ones blend', () => {
  const json = JSON.stringify(gpuRasterStyle({ bands: 4, kind: 'ortho', photometric: 2, alphaBand: 3 }))
  expect(json).toContain(JSON.stringify(['>', ['band', 4], 0]))
  expect(json).toContain(JSON.stringify(['/', ['band', 4], 255]))
  expect(JSON.stringify(gpuRasterStyle({ bands: 4, kind: 'ortho' }))).not.toContain('["band",4]')
})

describe('safeStretchRange', () => {
  it('never yields a NaN or zero-width stretch', () => {
    expect(safeStretchRange([2, 5])).toEqual([2, 5])
    expect(safeStretchRange([3, 3])).toEqual([3, 4])
    expect(safeStretchRange([3, null])).toEqual([3, 4])
    expect(safeStretchRange([undefined, 9])).toEqual([8, 9])
    expect(safeStretchRange(null)).toEqual([0, 255])
  })

  it('a DEM with no recorded zMax compiles a finite expression', () => {
    const json = JSON.stringify(
      gpuRasterStyle({ kind: 'dem', zMin: 12, zMax: null, bands: 1, bitsPerSample: 32, sampleFormat: 3 }),
    )
    expect(json).not.toMatch(/null|NaN/)
  })
})

it('a block-built DEM draws its ramp over a hillshade, NaN transparent, never steeper than its own cells', () => {
  const json = JSON.stringify(
    gpuRasterStyle({
      bands: 1,
      kind: 'dem',
      demRelief: { ramp: 'turbo', min: 0, max: 300, hillshade: true, gsd: 1.5 },
    }),
  )
  expect(json).toContain(JSON.stringify(['band', 1, 1, 0]))
  expect(json).toContain(JSON.stringify(['clamp', ['resolution'], 1.5, 3.4e38]))
  expect(json).toContain(JSON.stringify(['<', ['abs', ['band', 1]], 3.4e38]))
  expect(
    JSON.stringify(gpuRasterStyle({ bands: 1, demRelief: { ramp: 'turbo', min: 0, max: 1, hillshade: false } })),
  ).not.toContain('resolution')
})

// OpenLayers adds ".0" to a number's text without a dot: "1e+30" became "1e+30.0", a
// GLSL syntax error that left a block-built DEM's tiled layer blank. Every number in a
// relief style must read as a GLSL float once that is done.
it('every number in a DEM relief style compiles as a GLSL float', () => {
  const numbers = []
  const walk = (x) => (Array.isArray(x) ? x.forEach(walk) : typeof x === 'number' && numbers.push(x))
  for (const gsd of [1, 1.5, 5e-7, 2e-6, 0])
    for (const [min, max] of [
      [0, 300],
      [76.02, 149.99],
      [-1e21, 1e21],
    ])
      walk(
        gpuRasterStyle({ bands: 1, kind: 'dem', demRelief: { ramp: 'turbo', min, max, hillshade: true, gsd } }).color,
      )
  const asOpenLayers = (n) => {
    const t = n.toString()
    return t.includes('.') ? t : `${t}.0`
  }
  const glslFloat = /^-?(\d+\.\d*|\.\d+)(e[+-]?\d+)?$/i
  expect(numbers.map(asOpenLayers).filter((t) => !glslFloat.test(t))).toEqual([])
})
