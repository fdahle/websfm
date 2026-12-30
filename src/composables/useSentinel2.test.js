// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchSentinel2 } from './useSentinel2.js'

const feature = (id, scheme, w, e) => ({
  id,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [w, -18],
        [e, -18],
        [e, -16],
        [w, -16],
        [w, -18],
      ],
    ],
  },
  properties: { 'datetime': '2025-01-02T00:00:00Z', 'proj:epsg': 32701, 'eo:cloud_cover': 1 },
  assets: Object.fromEntries(
    ['red', 'green', 'blue'].map((k) => [
      k,
      { 'href': `${scheme}://x/${k}`, 'proj:shape': [10, 10], 'proj:transform': [10, 0, 0, 0, -10, 0] },
    ]),
  ),
})

// A catalogue that answers with what `scenes` holds over the box it is asked for.
function catalogue(scenes) {
  const asked = []
  vi.stubGlobal('fetch', async (_url, { body }) => {
    const q = JSON.parse(body)
    asked.push(q)
    const [w, , e] = q.bbox
    const features = (scenes[q.collections[0]] ?? []).filter((f) => {
      const lons = f.geometry.coordinates[0].map((c) => c[0])
      return Math.min(...lons) < e && Math.max(...lons) > w
    })
    return { ok: true, json: async () => ({ features }) }
  })
  return asked
}
afterEach(() => vi.unstubAllGlobals())

describe('searchSentinel2', () => {
  it('asks each side of the 180° meridian and gives the scenes of both', async () => {
    const asked = catalogue({
      'sentinel-2-l2a': [feature('west', 'https', 178, 179.95), feature('east', 'https', -180, -179)],
    })
    const { scenes } = await searchSentinel2({ bbox: [179.9, -17, 180.1, -16.9], source: 'a test' })
    expect(asked.map((q) => [q.bbox[0], Math.round(q.bbox[2] * 10) / 10])).toEqual([
      [179.9, 180],
      [-180, -179.9],
    ])
    expect(scenes.map((s) => s.id).sort()).toEqual(['east', 'west'])
  })

  it('asks Collection 1 where no scene can be read, and only there', async () => {
    const area = { bbox: [178.5, -17, 178.6, -16.9], source: 'a test' }
    catalogue({
      'sentinel-2-l2a': [feature('jp2', 's3', 178, 179)],
      'sentinel-2-c1-l2a': [feature('cog', 'https', 178, 179)],
    })
    expect((await searchSentinel2(area)).scenes.map((s) => s.id)).toEqual(['cog'])
    const asked = catalogue({ 'sentinel-2-l2a': [feature('jp2', 's3', 178, 179), feature('l2a', 'https', 178, 179)] })
    expect((await searchSentinel2(area)).scenes.map((s) => s.id)).toEqual(['l2a'])
    expect(asked).toHaveLength(1)
  })
})
