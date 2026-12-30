// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFootprintsStore } from './useFootprintsStore.js'
import { useProjectsStore } from './useProjectsStore.js'
import { usePosesStore } from './usePosesStore.js'
import { useLog } from '../composables/useLog.js'

describe('computeFootprints', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  function openTransientProject(crs = 'EPSG:32632') {
    const projects = useProjectsStore()
    projects.persistenceAvailable = false
    projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'aerial', crs }]
    projects.currentProjectId = 'project-1'
  }

  it('replaces the previous footprint set but keeps contour line layers', async () => {
    openTransientProject()
    const store = useFootprintsStore()
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]
    store.sets = [
      { id: 'old', name: 'footprints', source: 'computed', visible: true, footprints: [{ id: 'a', rings: [ring] }] },
      { id: 'imp', name: 'Imported', source: 'imported', visible: true, footprints: [{ id: 'b', rings: [ring] }] },
    ]
    await store.addLineSet([{ path: ring, level: 100, index: true }], 'EPSG:32632', 'Contours')

    await store.computeFootprints({ ground: 'absolute' })

    expect(store.sets.map((s) => s.name)).toEqual(['Imported', 'Contours'])
  })

  // Nadir photos 200 m above the ground, on both sides of `lon0`; a degree CRS.
  const pose = (lon) => ({ imageName: `${lon}`, x: lon > 180 ? lon - 360 : lon, y: -17, z: 200, enabled: true })
  const intrinsics = { focal: 3000, width: 4000, height: 3000 }
  async function footprintsAround(lon0, settings) {
    setActivePinia(createPinia())
    openTransientProject('EPSG:4326')
    usePosesStore().poses = [pose(lon0 - 0.002), pose(lon0 + 0.001)]
    const store = useFootprintsStore()
    const r = await store.computeFootprints({ assumeNadir: true, intrinsics, ...settings })
    expect(r.computed).toBe(2)
    return store.sets[0].footprints.map((f) => f.rings[0].map(([x, y]) => [x - lon0, y]))
  }

  it('computes footprints over the 180° meridian as they are elsewhere', async () => {
    const there = await footprintsAround(20, { ground: 'absolute', groundElev: 0 }),
      here = await footprintsAround(180, { ground: 'absolute', groundElev: 0 })
    here.forEach((ring, i) => {
      // In one piece, a whole turn off at most.
      const turn = 360 * Math.round((ring[0][0] - there[i][0][0]) / 360)
      ring.forEach(([x, y], k) => {
        expect(x - turn).toBeCloseTo(there[i][k][0], 8)
        expect(y).toBeCloseTo(there[i][k][1], 8)
      })
    })
  })

  it('reads the terrain around the block, not around the globe', async () => {
    const urls = []
    vi.stubGlobal('fetch', async (url) => {
      urls.push(String(url))
      throw new Error('offline')
    })
    setActivePinia(createPinia())
    openTransientProject('EPSG:4326')
    usePosesStore().poses = [pose(179.998), pose(180.001)]
    await useFootprintsStore().computeFootprints({ ground: 'dem', demSource: 'terrain', assumeNadir: true, intrinsics })
    const tiles = [...new Set(urls)].map((u) =>
      u
        .match(/\/(\d+)\/(\d+)\/(\d+)/)
        .slice(1)
        .map(Number),
    )
    expect(tiles.length).toBeGreaterThan(0)
    for (const [z, x] of tiles) {
      expect(z).toBeGreaterThan(10)
      expect([0, 1, 2 ** z - 2, 2 ** z - 1]).toContain(x)
    }
  })

  it('marks a search area over the 180° meridian as one polygon, and names the command that does', async () => {
    openTransientProject('EPSG:32760')
    const store = useFootprintsStore()
    await store.addSearchArea([179.9, -17, 180.1, -16.9], 'Taveuni')
    const xs = store.sets[0].footprints[0].rings[0].map((p) => p[0])
    // 0.2° of longitude at 17° S: 21 km.
    expect((Math.max(...xs) - Math.min(...xs)) / 1000).toBeCloseTo(21.4, 0)
    const { entries } = useLog()
    expect(entries.value.at(-1).command).toBe('layer box 179.9 -17 -179.9 -16.9 Taveuni')
  })
})
