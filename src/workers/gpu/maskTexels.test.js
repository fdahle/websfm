// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { maskTexels } from './maskTexels.js'

// The kernel's rule before (mvs.rs mask_hit, and patchmatch.wgsl until the one-load
// test): any of the four texels a bilinear sample at (cu, cv) weighs is masked, the +1
// clamped to the last column and row.
const fourTexels = (mask, w, h, cu, cv) => {
  const x0 = Math.floor(cu),
    y0 = Math.floor(cv)
  const x1 = Math.min(x0 + 1, w - 1),
    y1 = Math.min(y0 + 1, h - 1)
  return !!(mask[y0 * w + x0] || mask[y0 * w + x1] || mask[y1 * w + x0] || mask[y1 * w + x1])
}

// patchmatch.wgsl maskHit as it reads maskTexels' output: no load inside the clear
// rectangle, else the one texel at the floor.
const oneLoad = ({ texels, clear }, w, cu, cv) => {
  const x = Math.floor(cu),
    y = Math.floor(cv)
  if (x >= clear[0] && x <= clear[2] && y >= clear[1] && y <= clear[3]) return false
  return texels[y * w + x] > 127
}

// A deterministic generator (xorshift32), so a failure reproduces.
const rng = (seed) => () => {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return (seed >>> 0) / 2 ** 32
}

// Every sample point the kernel can ask about: (cu, cv) in [0, w-1] × [0, h-1], with
// the texel edges and the last column and row (the clamp) included on purpose.
const samplePoints = (w, h, rand, n) => {
  const pts = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pts.push([x, y], [x + 0.5, y + 0.25])
  pts.push([w - 1, h - 1], [w - 1, 0], [0, h - 1])
  for (let i = 0; i < n; i++) pts.push([rand() * (w - 1), rand() * (h - 1)])
  return pts.filter(([u, v]) => u <= w - 1 && v <= h - 1)
}

const agrees = (mask, w, h, seed) => {
  const t = maskTexels(mask, w, h)
  const rand = rng(seed)
  for (const [cu, cv] of samplePoints(w, h, rand, 2000)) {
    if (oneLoad(t, w, cu, cv) !== fourTexels(mask, w, h, cu, cv)) return { cu, cv }
  }
  return null
}

describe('maskTexels', () => {
  it('gives the four-texel answer with one load, on random masks', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = rng(seed * 7919)
      const w = 3 + Math.floor(rand() * 30),
        h = 3 + Math.floor(rand() * 30)
      const density = [0.002, 0.02, 0.2][seed % 3]
      const mask = Uint8Array.from({ length: w * h }, () => (rand() < density ? 1 : 0))
      expect(agrees(mask, w, h, seed), `seed ${seed}, ${w}×${h}`).toBeNull()
    }
  })

  it('gives the four-texel answer on a lens whose corners fall off the photo', () => {
    // Barrel distortion removed: the four corners of the undistorted grid sample off the
    // photo (depthRasters.js `outside`).
    const w = 120,
      h = 80
    const mask = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = Math.min(x, w - 1 - x),
          dy = Math.min(y, h - 1 - y)
        if (dx + dy < 12) mask[y * w + x] = 1
      }
    expect(agrees(mask, w, h, 99)).toBeNull()
    const { clear } = maskTexels(mask, w, h)
    // The interior is clear: the rectangle covers most of the photo, so most taps load
    // nothing.
    const area = (clear[2] - clear[0] + 1) * (clear[3] - clear[1] + 1)
    expect(area / (w * h)).toBeGreaterThan(0.7)
  })

  it('gives the four-texel answer on a film frame with fiducial marks', () => {
    const w = 90,
      h = 90
    const mask = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const frame = x < 4 || y < 4 || x >= w - 4 || y >= h - 4
        const fid = (Math.abs(x - 45) < 3 && y < 10) || (Math.abs(y - 45) < 3 && x > w - 10)
        if (frame || fid) mask[y * w + x] = 1
      }
    expect(agrees(mask, w, h, 5)).toBeNull()
  })

  it('leaves no set texel inside the clear rectangle', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rand = rng(seed * 104729)
      const w = 5 + Math.floor(rand() * 40),
        h = 5 + Math.floor(rand() * 40)
      const mask = Uint8Array.from({ length: w * h }, () => (rand() < 0.01 ? 1 : 0))
      const { texels, clear } = maskTexels(mask, w, h)
      for (let y = clear[1]; y <= clear[3]; y++)
        for (let x = clear[0]; x <= clear[2]; x++) expect(texels[y * w + x], `seed ${seed} (${x}, ${y})`).toBe(0)
    }
  })

  it('clears the whole source without a masked pixel, and nothing when all are masked', () => {
    expect(maskTexels(new Uint8Array(6 * 4), 6, 4).clear).toEqual([0, 0, 5, 3])
    const all = maskTexels(new Uint8Array(6 * 4).fill(1), 6, 4)
    expect(all.clear[0]).toBeGreaterThan(all.clear[2])
    expect([...all.texels].every((v) => v === 255)).toBe(true)
  })

  it('marks a texel whose right or lower neighbour is masked, clamped at the last column and row', () => {
    // One masked pixel at (2, 1) in a 4×3 source: texels (1..2, 0..1) read it.
    const mask = new Uint8Array(12)
    mask[1 * 4 + 2] = 1
    const set = []
    const { texels } = maskTexels(mask, 4, 3)
    texels.forEach((v, i) => v && set.push([i % 4, Math.floor(i / 4)]))
    expect(set).toEqual([
      [1, 0],
      [2, 0],
      [1, 1],
      [2, 1],
    ])
    // At the last column the +1 is the column itself.
    const edge = new Uint8Array(12)
    edge[2 * 4 + 3] = 1
    const e = maskTexels(edge, 4, 3).texels
    expect([...e].map((v) => (v ? 1 : 0))).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1])
  })
})
