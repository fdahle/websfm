// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { beforeAll, describe, expect, it } from 'vitest'
import { filmFromScans, findFiducials, frameMask } from '../src/film.js'
import { syntheticFilmScan } from '../../../src/core/sfm/syntheticFilm.testutil.js'

describe('fiducial marks', () => {
  const rgba = ({ data, width, height }) => {
    const out = new Uint8ClampedArray(4 * width * height)
    for (let i = 0; i < data.length; i++) out.fill(data[i], 4 * i, 4 * i + 3)
    return { data: out, width, height }
  }
  const drawn = [
    { seed: 1 },
    { seed: 2, shift: [8, -5], rotDeg: 0.4 },
    { seed: 3, shift: [-7, 4], rotDeg: -0.3, faint: ['corner-tr'] },
    { seed: 4, missing: ['side-left'] },
  ].map((o) => syntheticFilmScan({ W: 1000, H: 960, ...o }))
  let found
  beforeAll(async () => {
    const progress = []
    found = await findFiducials(
      drawn.map((s, id) => (id % 2 ? { id, load: async () => rgba(s.gray) } : { id, ...rgba(s.gray) })),
      { onProgress: (p) => progress.push(p.fraction) },
    )
    expect(progress.at(-1)).toBe(1)
    expect(progress.every((f, i) => !i || f >= progress[i - 1])).toBe(true)
  }, 120_000)

  it('are found in every scan, counted from pixel centres', () => {
    found.forEach((scan, i) => {
      const { marks } = drawn[i]
      expect(scan).toMatchObject({ id: i, width: 1000, height: 960 })
      expect(scan.marks.map((m) => m.name).sort()).toEqual(Object.keys(marks).sort())
      // The drawing counts from the corner of the first pixel.
      const off = scan.marks.map((m) => [m.x + 0.5 - marks[m.name][0], m.y + 0.5 - marks[m.name][1]])
      for (const [k, d] of off.entries()) expect(Math.hypot(...d), scan.marks[k].name).toBeLessThan(0.6)
      const mean = [0, 1].map((k) => off.reduce((s, d) => s + d[k], 0) / off.length)
      expect(Math.hypot(...mean)).toBeLessThan(0.25)
    })
  })

  it('say where one is missing, and where the picture is', () => {
    const [gone] = found[3].missing
    expect(gone.name).toBe('side-left')
    // Opposite the mark on the right.
    const right = found[3].marks.find((m) => m.name === 'side-right')
    expect(Math.abs(gone.x + right.x - 999)).toBeLessThan(6)
    const mask = frameMask(found[0])
    expect(mask[0]).toBe(1)
    expect(mask[480 * 1000 + 500]).toBe(0)
    const open = mask.reduce((n, v) => n + (v ? 0 : 1), 0) / mask.length
    expect(open).toBeGreaterThan(0.6)
    expect(open).toBeLessThan(0.85)
  })

  it('make a camera when there is no certificate', () => {
    const film = filmFromScans(found, { pixelSize: 0.02, focal: 150 })
    expect(film).toMatchObject({ focal: 150, principalPoint: [0, 0] })
    const at = Object.fromEntries(film.marks.map((m) => [m.name, m]))
    // Drawn at 0.43 of the long side from the middle.
    expect(at['corner-br'].x - at['corner-tl'].x).toBeCloseTo(2 * 0.43 * 1000 * 0.02, 1)
    expect(at['side-bottom'].y - at['side-top'].y).toBeCloseTo(2 * 0.43 * 1000 * 0.02, 1)
    expect(() => filmFromScans(found, { focal: 150 })).toThrow(/pixelSize/)
  })
})
