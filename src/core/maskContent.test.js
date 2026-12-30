// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  coarseMaskRgba,
  colourKeyMask,
  contentMask,
  dilateMask,
  dropSmall,
  erodeMask,
  keepEdgeConnected,
  lowTextureMask,
  openClose,
  parseHexColour,
  textureMap,
} from './maskContent.js'

const count = (m) => m.reduce((a, v) => a + v, 0)
const at = (m, w, x, y) => m[y * w + x]

// A w×h 0/1 mask with the rectangle [x0, x1) × [y0, y1) set.
function rect(w, h, x0, y0, x1, y1) {
  const m = new Uint8Array(w * h)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1
  return m
}

// An RGBA raster filled by `fill(x, y)` → [r, g, b].
function raster(w, h, fill) {
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fill(x, y)
      const o = (y * w + x) * 4
      d[o] = r
      d[o + 1] = g
      d[o + 2] = b
      d[o + 3] = 255
    }
  return d
}

describe('binary morphology', () => {
  it('grows one pixel into a (2r+1)² square and shrinks a block by r on each side', () => {
    const w = 21,
      h = 21
    const d = dilateMask(rect(w, h, 10, 10, 11, 11), w, h, 3)
    expect(count(d)).toBe(49)
    expect(at(d, w, 7, 7)).toBe(1)
    expect(at(d, w, 6, 10)).toBe(0)
    const e = erodeMask(rect(w, h, 5, 5, 16, 16), w, h, 2)
    expect(count(e)).toBe(7 * 7)
    expect(at(e, w, 7, 7)).toBe(1)
    expect(at(e, w, 6, 7)).toBe(0)
  })

  it('leaves a block touching the raster edge whole at that edge when eroding', () => {
    const w = 10,
      h = 10
    const e = erodeMask(rect(w, h, 0, 0, 10, 5), w, h, 1)
    // The raster's edge does not erode: rows 0..3 stay, row 4 goes (it borders row 5).
    expect(count(e)).toBe(4 * 10)
  })

  it('round-trips a solid block through open-close, drops a speck and fills a pinhole', () => {
    const w = 40,
      h = 40
    const block = rect(w, h, 8, 8, 32, 32)
    expect(openClose(block, w, h, 2)).toEqual(block)
    const noisy = block.slice()
    noisy[20 * w + 20] = 0 // pinhole
    noisy[2 * w + 2] = 1 // speck
    expect(openClose(noisy, w, h, 2)).toEqual(block)
  })

  it('keeps only the areas touching the edge', () => {
    const w = 30,
      h = 30
    const m = rect(w, h, 0, 0, 30, 5) // a band along the top
    for (let y = 12; y < 18; y++) for (let x = 12; x < 18; x++) m[y * w + x] = 1 // an island
    const k = keepEdgeConnected(m, w, h)
    expect(count(k)).toBe(150)
    expect(at(k, w, 15, 15)).toBe(0)
  })

  it('drops small islands and fills small holes', () => {
    const w = 30,
      h = 30
    const m = rect(w, h, 0, 0, 30, 15)
    m[5 * w + 5] = 0 // a 1 px hole
    m[25 * w + 25] = 1 // a 1 px island
    const out = dropSmall(m, w, h, 4)
    expect(out).toEqual(rect(w, h, 0, 0, 30, 15))
  })
})

describe('colour key', () => {
  it('parses a hex colour', () => {
    expect(parseHexColour('#ff8000')).toEqual([255, 128, 0])
    expect(parseHexColour('nope')).toBeNull()
  })

  it('cuts dark and bright by brightness, and a picked colour per channel', () => {
    const w = 4,
      h = 1
    const px = [
      [0, 0, 0],
      [38, 38, 38],
      [40, 40, 40],
      [255, 255, 255],
    ]
    const rgba = raster(w, h, (x) => px[x])
    // 15 % of 255 = 38.25: 0 and 38 are dark, 40 is not.
    expect([...colourKeyMask(rgba, w, h, { mode: 'dark', tolerance: 0.15 })]).toEqual([1, 1, 0, 0])
    expect([...colourKeyMask(rgba, w, h, { mode: 'bright', tolerance: 0.15 })]).toEqual([0, 0, 0, 1])
    const green = raster(
      3,
      1,
      (x) =>
        [
          [0, 200, 0],
          [20, 180, 30],
          [60, 200, 0],
        ][x],
    )
    // 15 % of 255 = 38.25 per channel: the second is 20/20/30 off, the third 60 off in red.
    expect([...colourKeyMask(green, 3, 1, { mode: 'pick', colour: [0, 200, 0], tolerance: 0.15 })]).toEqual([1, 1, 0])
  })
})

describe('flat areas', () => {
  // Top half: a smooth sky gradient; bottom half: a checkerboard of 4 px squares.
  const w = 120,
    h = 120
  const gray = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      gray[y * w + x] = y < 60 ? 150 + Math.round(y / 4) : ((x >> 2) + (y >> 2)) % 2 ? 200 : 60

  it('measures the mean step between neighbours: a ramp of 1 level per 4 px, a strong checkerboard', () => {
    const tex = textureMap(gray, w, h, { window: 3, blur: 0 })
    expect(tex[10 * w + 60]).toBeLessThan(0.5)
    expect(tex[100 * w + 60]).toBeGreaterThan(20)
  })

  it('masks the flat half and keeps the textured one', () => {
    const m = lowTextureMask(gray, w, h, { threshold: 2, window: 3, blur: 0 })
    expect(at(m, w, 60, 20)).toBe(1)
    expect(at(m, w, 60, 100)).toBe(0)
    // Up to the window's reach of the border, the flat half is all masked.
    for (let y = 0; y < 55; y++) expect(at(m, w, 60, y)).toBe(1)
    for (let y = 62; y < h; y++) expect(at(m, w, 60, y)).toBe(0)
  })
})

describe('contentMask', () => {
  // A black bed along the left edge, a dark blob in the middle, grey speckle elsewhere.
  const w = 200,
    h = 100
  const rgba = raster(w, h, (x, y) => {
    if (x < 30) return [5, 5, 5]
    if (x >= 90 && x < 110 && y >= 40 && y < 60) return [5, 5, 5]
    return (x * 7 + y * 13) % 11 === 0 ? [20, 20, 20] : [128, 128, 128]
  })

  it('masks a dark bed at the edge, not a dark blob inside or the speckle', () => {
    const r = contentMask(rgba, w, h, { colour: { mode: 'dark', tolerance: 15, edgeOnly: true, grow: 0 } })
    expect(r.colourShare).toBeCloseTo(0.15, 2)
    expect(r.share).toBe(r.colourShare)
    expect(at(r.mask, w, 10, 50)).toBe(1)
    expect(at(r.mask, w, 100, 50)).toBe(0)
    expect(at(r.mask, w, 150, 50)).toBe(0)
  })

  it('masks the blob too with the edge rule off, and grows by native px times the scale', () => {
    const all = contentMask(rgba, w, h, { colour: { mode: 'dark', tolerance: 15, edgeOnly: false, grow: 0 } })
    expect(at(all.mask, w, 100, 50)).toBe(1)
    // 20 native px at 0.25 raster px per native px: 5 px more on the bed's inner side.
    const grown = contentMask(rgba, w, h, { colour: { mode: 'dark', tolerance: 15, edgeOnly: true, grow: 20 } }, 0.25)
    expect(at(grown.mask, w, 34, 50)).toBe(1)
    expect(at(grown.mask, w, 35, 50)).toBe(0)
  })

  it('does nothing with both rules off, and draws the mask red on transparent', () => {
    const r = contentMask(rgba, w, h, {})
    expect(r.share).toBe(0)
    const px = coarseMaskRgba(new Uint8Array([1, 0]), 2, 1)
    expect([...px]).toEqual([255, 0, 0, 255, 0, 0, 0, 0])
  })
})
