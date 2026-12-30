// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { exportGridEffect, exportPointsEffect, exportTrianglesEffect } from './export.js'
import { render } from '../i18n/index.js'

describe('export step effects', () => {
  const classes = [
    { value: 2, count: 1200 },
    { value: 7, count: 34 },
    { value: 1, count: 5000 },
  ]

  it('counts the points the class filter leaves out, with the Region or without', () => {
    const left = render(exportPointsEffect({ classes, excluded: [7, 2] }))
    expect(left).toMatch(/1,234/)
    expect(render(exportPointsEffect({ classes, excluded: [7, 2], inRegion: true }))).toMatch(/1,234/)
    expect(render(exportPointsEffect({ classes, excluded: [7, 2], inRegion: true }))).not.toBe(left)
    expect(render(exportPointsEffect({ classes }))).not.toMatch(/\d/)
    expect(render(exportPointsEffect({ classes, inRegion: true }))).not.toBe(render(exportPointsEffect({ classes })))
  })

  it('says how many points the Region leaves, once they are counted', () => {
    expect(render(exportPointsEffect({ classes, inRegion: true, kept: 4321 }))).toBe(
      'Writes only the points inside the Region. 4,321 points are written.',
    )
    // Counted only with the Region on: without it the class line stands alone.
    expect(render(exportPointsEffect({ classes, kept: 4321 }))).toBe('Writes every point.')
    expect(render(exportPointsEffect({ classes, inRegion: true, kept: 0 }))).toMatch(/0 points are written/)
  })

  it('reduces a mesh only to a target below its count', () => {
    expect(render(exportTrianglesEffect({ triangles: 50000 }))).toBe('Writes all 50,000 triangles.')
    expect(render(exportTrianglesEffect({ triangles: 50000, target: 60000 }))).toBe('Writes all 50,000 triangles.')
    expect(render(exportTrianglesEffect({ triangles: 50000, target: 9999.6 }))).toMatch(
      /^Reduces 50,000 triangles to about 10,000/,
    )
    expect(render(exportTrianglesEffect({ triangles: 50000, target: 10000, textured: true }))).not.toBe(
      render(exportTrianglesEffect({ triangles: 50000, target: 10000 })),
    )
  })

  it('gives the grid size, or says a reprojected one is sized as it is written', () => {
    expect(render(exportGridEffect({ width: 4000, height: 3000, gsd: 0.05 }, 'm'))).toBe('4,000 × 3,000 px at 0.05 m')
    expect(render(exportGridEffect(null, 'm'))).toMatch(/^Reprojected/)
  })
})
