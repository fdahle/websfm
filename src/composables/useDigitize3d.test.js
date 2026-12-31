// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import initRecon from '../wasm/reconstruction/reconstruction.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useVectors3dStore } from '../stores/useVectors3dStore.js'
import { useDigitize3d } from './useDigitize3d.js'
import { useImageViewSettings } from './useImageViewSettings.js'

beforeAll(async () => {
  const url = new URL('../wasm/reconstruction/reconstruction_bg.wasm', import.meta.url)
  await initRecon({ module_or_path: await readFile(fileURLToPath(url)) })
})

// Three photos side by side, looking along +Z at a wall 5 away, and one that did not align.
const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const AT = { a: 0, b: 0.8, c: 1.6 }
const WALL = [
  [0.4, 0.1, 5],
  [1.4, 0.1, 5],
]
// Tie points on the wall: how deep a mark's ray is looked along before it has a position.
const TIES = { count: 4, pos: Float64Array.from([0, 0, 5, 1, 0, 5, 2, 0, 5, 1, 1, 5]) }
// Where a photo records a position, with the half pixel from pixel centres to edges.
const seen = (id, [x, y, z]) => ({ px: (K.fx * (x - AT[id])) / z + K.cx + 0.5, py: (K.fy * y) / z + K.cy + 0.5 })

const align = (scale) => {
  const cameras = new Map(Object.keys(AT).map((id) => [`u-${id}`, { R: I, t: [-scale * AT[id], 0, 0], K }]))
  useReconstructionStore().clouds = [{ id: `s${scale}`, kind: 'sparse', name: 'Sparse', cameras, points: TIES }]
}

let tool, store, activeTab
beforeEach(() => {
  setActivePinia(createPinia())
  useImageViewSettings().patchImageView({ digitize3d: false, maskEdit: false, gcpEdit: false })
  useImagesStore().images = [...Object.keys(AT), 'out'].map((id) => ({
    id,
    uuid: `u-${id}`,
    name: `${id}.jpg`,
    meta: { width: 1000, height: 800 },
  }))
  align(1)
  store = useVectors3dStore()
  activeTab = ref({ type: 'viewer' })
  tool = useDigitize3d({ activeTab, openImageTab: (id) => (activeTab.value = { type: 'image', imageId: id }) })
})
const click = (P) => tool.clickPhoto({ ...seen(activeTab.value.imageId, P), reach: 3 })
const solved = () => vi.waitFor(() => expect(store.solved[0]?.solved).toBe(2))

describe('drawing a line through the photos', () => {
  it('opens an aligned photo from another view, and leaves the mask and GCP modes', async () => {
    useImageViewSettings().patchImageView({ gcpEdit: true })
    tool.toggle()
    expect(activeTab.value.imageId).toBe('a')
    expect(tool.active.value).toBe(true)
    expect(useImageViewSettings().imageViewPrefs.value.gcpEdit).toBe(false)
    tool.toggle()
    expect(tool.active.value).toBe(false)
  })

  it('walks the vertices again in the next photo, and places them', async () => {
    tool.toggle()
    WALL.forEach(click)
    expect(tool.vertexRows.value.map((v) => [v.photos, v.here])).toEqual([
      [1, true],
      [1, true],
    ])
    await vi.waitFor(() => expect(store.solved[0]?.vertices).toHaveLength(2))
    expect(tool.nextPhoto.value.vertex).toBe(1)
    tool.openNextPhoto()
    await nextTick()
    const first = store.lines[0].vertices.map((v) => v.id)
    expect(tool.vertexId.value).toBe(first[0])
    click(WALL[0])
    expect(tool.vertexId.value).toBe(first[1])
    click(WALL[1])
    // Every vertex is marked here: the next click starts a new one.
    expect(tool.vertexId.value).toBeNull()
    await solved()
    tool.lines3dScene.value[0].points.forEach((p, i) => p.forEach((c, k) => expect(c).toBeCloseTo(WALL[i][k], 6)))
    expect(tool.lineLength.value.length).toBeCloseTo(1, 6)
    expect(tool.canExport.value).toBe(true)
  })

  it('chooses the vertex whose mark is clicked, and moves that mark', () => {
    tool.toggle()
    WALL.forEach(click)
    click(WALL[0])
    expect(store.lines[0].vertices).toHaveLength(2)
    expect(tool.vertexId.value).toBe(store.lines[0].vertices[0].id)
    click([0.5, 0.2, 5])
    expect(store.lines[0].vertices[0].marks).toEqual([{ imageId: 'a', ...seen('a', [0.5, 0.2, 5]) }])
  })

  it('takes no mark in a photo without a camera', async () => {
    tool.toggle()
    activeTab.value = { type: 'image', imageId: 'out' }
    await nextTick()
    expect(tool.frontAligned.value).toBe(false)
    tool.clickPhoto({ px: 10, py: 10 })
    expect(store.lines).toEqual([])
  })

  it('moves the lines with a new alignment, keeping the marks', async () => {
    tool.toggle()
    WALL.forEach(click)
    activeTab.value = { type: 'image', imageId: 'c' }
    await nextTick()
    WALL.forEach(click)
    await solved()
    const marks = JSON.stringify(store.lines)
    // The same photos in a model twice the size.
    align(2)
    await vi.waitFor(() => expect(tool.lineLength.value.length).toBeCloseTo(2, 6))
    expect(JSON.stringify(store.lines)).toBe(marks)
  })
})
