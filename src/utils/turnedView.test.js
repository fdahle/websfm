// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { turnPosition } from '../core/features/turn.js'
import { fitTurned, toPanel, toPhoto, zoomTurned } from './turnedView.js'

const size = { w: 640, h: 480 }
const near = (a, b) => Object.keys(b).forEach((k) => expect(a[k]).toBeCloseTo(b[k], 8))

describe('a photo shown turned', () => {
  it('puts each pixel where the turned photo has it, at every quarter turn', () => {
    for (const turn of [0, 90, 180, 270]) {
      const view = fitTurned(size, 4000, 3000, turn)
      const [w, h] = turn % 180 ? [3000, 4000] : [4000, 3000]
      const left = (size.w - w * view.scale) / 2,
        top = (size.h - h * view.scale) / 2
      const [x, y] = turnPosition(700, 2500, 4000, 3000, turn)
      near(toPanel(view, size, 700, 2500), { x: left + x * view.scale, y: top + y * view.scale })
      // The whole photo fits, and touches the panel's border.
      expect(Math.min(left, top)).toBeCloseTo(0, 8)
    }
  })
  it('reads a click back to the pixel under it, at any angle', () => {
    const view = { cx: 1234, cy: 567, scale: 0.37, turn: -133 }
    const { x, y } = toPanel(view, size, 1500, 820)
    near(toPhoto(view, size, x, y), { px: 1500, py: 820 })
  })
  it('zooms about the pointer, within its limits', () => {
    const view = { cx: 1234, cy: 567, scale: 0.37, turn: 40 }
    const before = toPhoto(view, size, 100, 60)
    const after = zoomTurned(view, size, 3, 100, 60, 0.01, 40)
    expect(after.scale).toBeCloseTo(1.11, 8)
    near(toPhoto(after, size, 100, 60), before)
    expect(zoomTurned(view, size, 1e6, 0, 0, 0.01, 40).scale).toBe(40)
  })
  it('has no view for a hidden panel', () => {
    expect(fitTurned({ w: 0, h: 0 }, 4000, 3000, 0)).toBeNull()
  })
})
