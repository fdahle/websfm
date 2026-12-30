// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { cameraColours, CAMERA_COLOUR_STEPS, NO_VALUE_COLOUR } from './cameraColour.js'
import { viridisColor } from '../products/colormap.js'

const hex = ([r, g, b]) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)
const rows = Array.from({ length: 101 }, (_, i) => ({ uuid: `c${i}`, nObs: 100 + i, rmsPx: i / 100 }))

describe('camera colours', () => {
  it('draws plain cameras without a scale', () => {
    expect(cameraColours(rows, 'plain')).toBeNull()
    expect(cameraColours([{ uuid: 'a', nObs: 0, rmsPx: null }], 'error')).toBeNull()
  })

  it('ramps the reprojection error from 0 px to its 98th percentile', () => {
    const { colours, legend } = cameraColours(rows, 'error')
    expect(legend).toMatchObject({ field: 'camera:error', ramp: 'viridis', min: 0 })
    expect(legend.max).toBeCloseTo(0.98, 10) // nearest rank of 101 values
    expect(colours.get('c0')).toBe(hex(viridisColor(0)))
    // At and beyond the top of the range: the last colour of the ramp.
    expect(colours.get('c98')).toBe(hex(viridisColor(1)))
    expect(colours.get('c100')).toBe(hex(viridisColor(1)))
    // Snapped to a few steps, so the frustums share materials.
    expect(new Set(colours.values()).size).toBeLessThanOrEqual(CAMERA_COLOUR_STEPS)
  })

  it('ramps observations over the 2nd to 98th percentile; a camera without any is grey', () => {
    const { colours, legend } = cameraColours([...rows, { uuid: 'none', nObs: 0, rmsPx: null }], 'observations')
    expect(legend.min).toBe(102)
    expect(legend.max).toBe(198)
    expect(colours.get('c0')).toBe(hex(viridisColor(0)))
    expect(colours.get('none')).toBe(NO_VALUE_COLOUR)
  })

  it('gives one value a usable range', () => {
    const { legend } = cameraColours([{ uuid: 'a', nObs: 50, rmsPx: 0.4 }], 'observations')
    expect(legend.max).toBeGreaterThan(legend.min)
  })
})
