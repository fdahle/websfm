// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { captureDates, estimateSharePage, hostsTooSmall, shareConfig, sharePageHtml, shareTiles } from './sharePage.js'
import { tileResolution } from './webTiles.js'

describe('shareConfig', () => {
  const map = {
    bbox: [8, 50, 8.1, 50.1],
    ortho: { url: 'ortho/{z}/{x}/{y}.webp', minZoom: 15, maxZoom: 21, cell: 0.05 },
  }

  it('leaves out what the user did not choose to publish', () => {
    const c = shareConfig({ title: 'Site', map })
    expect(Object.keys(c).sort()).toEqual(['format', 'madeWith', 'map', 'title'])
    expect(c.map).toEqual(map)
    expect(JSON.stringify(c)).not.toMatch(/camera|background|note|credit/)
  })

  it('writes the camera positions without their heights, to about 10 cm', () => {
    const c = shareConfig({ title: 'Site', map, cameras: [[8.012345678, 50.0987654321, 312.4]] })
    expect(c.map.cameras).toEqual([[8.012346, 50.098765]])
  })

  it('does not change the map it was given', () => {
    shareConfig({ title: 'Site', map, cameras: [[8, 50]], background: true })
    expect(map).not.toHaveProperty('cameras')
    expect(map).not.toHaveProperty('background')
  })

  it('names no CRS for a local frame', () => {
    expect(shareConfig({ title: 'x', crs: 'local' })).not.toHaveProperty('crs')
    expect(shareConfig({ title: 'x', crs: 'EPSG:25832' }).crs).toBe('EPSG:25832')
  })
})

describe('sharePageHtml', () => {
  const template = '<html><head><title>WebSfM</title></head><body></body></html>'
  it('puts the title in the head as text, never as markup', () => {
    const html = sharePageHtml(template, { title: '</title><script>alert(1)</script>', note: '" onload="x' })
    expect(html).not.toContain('<script>')
    expect(html.match(/<\/title>/g)).toHaveLength(1)
    expect(html).not.toContain('content="" onload')
  })
  it('keeps a title that looks like a replacement pattern', () => {
    expect(sharePageHtml(template, { title: "$& $' $1" })).toContain('<title>$&#38; $&#39; $1</title>')
  })
})

describe('shareTiles', () => {
  const box = { bbox: [8.0, 50.0, 8.005, 50.003], gsd: 0.03 }
  it('reads the raster at its own zoom and writes coarser ones when asked', () => {
    const full = shareTiles(box),
      half = shareTiles(box, 1)
    expect(full.maxZoom).toBe(full.renderZoom)
    expect(full.cell).toBe(0.03)
    expect(half.maxZoom).toBe(full.maxZoom - 1)
    expect(half.renderZoom).toBe(full.renderZoom)
    expect(half.cell).toBeCloseTo(tileResolution(50.0015, half.maxZoom), 9)
    // The finest zoom holds about three quarters of all tiles.
    expect(half.tiles / full.tiles).toBeGreaterThan(0.2)
    expect(half.tiles / full.tiles).toBeLessThan(0.35)
  })
  it('never leaves out the coarsest zoom', () => {
    const t = shareTiles(box, 30)
    expect(t.maxZoom).toBe(t.minZoom)
    expect(t.tiles).toBeGreaterThan(0)
  })
})

describe('the size of the page', () => {
  it('adds up its parts', () => {
    const none = estimateSharePage({})
    const cloud = estimateSharePage({ points: 40_000_000 })
    expect(cloud.bytes - none.bytes).toBe(800_000_000)
    expect(estimateSharePage({ downloads: [5e8] }).largest).toBe(5e8)
  })
  it('names the hosts it does not fit, and why', () => {
    const ok = { files: 500, bytes: 5e7, largest: 1e6 }
    expect(hostsTooSmall(ok)).toEqual([])
    expect(hostsTooSmall({ ...ok, files: 20_001 }).map((h) => [h.id, h.why])).toEqual([['cloudflare', 'files']])
    expect(hostsTooSmall({ ...ok, bytes: 1.1e9 }).map((h) => [h.id, h.why])).toEqual([['github', 'bytes']])
    expect(hostsTooSmall({ ...ok, largest: 2e8 }).map((h) => h.why)).toEqual(['file', 'file'])
  })
})

describe('captureDates', () => {
  const at = (...d) => new Date(...d).getTime() / 1000
  it('gives the day, or the first and last', () => {
    expect(captureDates([null, at(2026, 4, 4, 9), at(2026, 4, 4, 23, 59)])).toBe('2026-05-04')
    expect(captureDates([at(2026, 4, 6, 1), at(2026, 4, 4, 9)])).toBe('2026-05-04 – 2026-05-06')
    expect(captureDates([null, undefined])).toBe('')
  })
})
