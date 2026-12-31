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

let tool, store, activeTab, tabs
beforeEach(() => {
  setActivePinia(createPinia())
  useImagesStore().images = [...Object.keys(AT), 'out'].map((id) => ({
    id,
    uuid: `u-${id}`,
    name: `${id}.jpg`,
    meta: { width: 1000, height: 800 },
  }))
  align(1)
  store = useVectors3dStore()
  activeTab = ref({ type: 'viewer' })
  tabs = { closed: 0 }
  tool = useDigitize3d({
    activeTab,
    openDigitizeTab: () => (activeTab.value = { type: 'digitize' }),
    closeDigitizeTab: () => {
      tabs.closed++
      activeTab.value = { type: 'viewer' }
    },
  })
})
const left = async (P) => {
  tool.clickLeft(seen(tool.leftId.value, P))
  await nextTick()
}
const right = async (P) => {
  tool.clickRight(seen(tool.rightId.value, P))
  await nextTick()
}
const start = async () => {
  tool.start()
  tool.showLeft('a')
  await nextTick()
}
const solved = (n = 2) => vi.waitFor(() => expect(store.solved[0]?.solved).toBe(n))

describe('drawing a line in two photos', () => {
  it('starts in the photo in front, and in an aligned one when that is not', () => {
    activeTab.value = { type: 'image', imageId: 'c' }
    tool.start()
    expect([tool.active.value, tool.leftId.value, tool.rightId.value]).toEqual([true, 'c', null])
    activeTab.value = { type: 'image', imageId: 'out' }
    tool.start()
    expect(tool.leftId.value).toBe('c')
    expect(tool.photos.value.map((p) => p.id)).toEqual(['a', 'b', 'c'])
  })

  it('takes each point on the left, then on the right, and places it', async () => {
    await start()
    expect(tool.step.value).toBe('draw')
    for (const [i, P] of WALL.entries()) {
      await left(P)
      expect([tool.step.value, tool.targetNumber.value]).toEqual(['find', i + 1])
      // The second photo looks at the wall's depth along the mark: where the point is.
      const at = seen(tool.rightId.value, P)
      expect(tool.rightFocus.value.at[0]).toBeCloseTo(at.px, 0)
      expect(tool.rightFocus.value.at[1]).toBeCloseTo(at.py, 0)
      await right(P)
      expect(tool.step.value).toBe('draw')
    }
    await solved()
    expect(store.lines).toHaveLength(1)
    tool.lines3dScene.value[0].points.forEach((p, i) => p.forEach((c, k) => expect(c).toBeCloseTo(WALL[i][k], 6)))
    expect(tool.lineRow.value).toMatchObject({ points: 2, in3d: 2 })
    expect(tool.lineRow.value.length.length).toBeCloseTo(1, 6)
    expect(tool.canExport.value).toBe(true)
  })

  it('takes a whole line on the left first, then asks for its points in order', async () => {
    await start()
    for (const P of WALL) await left(P)
    expect(tool.targetNumber.value).toBe(1)
    await right(WALL[0])
    expect(tool.targetNumber.value).toBe(2)
    await right(WALL[1])
    await solved()
    // Nothing left to find: a click on the right does nothing.
    await right([0, 0, 5])
    expect(store.lines[0].vertices.map((v) => v.marks.length)).toEqual([2, 2])
  })

  it('keeps the second photo from point to point, and goes round the others when asked', async () => {
    await start()
    await left(WALL[0])
    const first = tool.rightId.value
    await right(WALL[0])
    await left(WALL[1])
    expect(tool.rightId.value).toBe(first)
    tool.otherPhoto()
    const second = tool.rightId.value
    expect(new Set(['a', first, second]).size).toBe(3)
    await right(WALL[1])
    await solved()
    // A third photo for a point that has two.
    const [v1] = store.lines[0].vertices
    tool.selectVertex(v1.id)
    await nextTick()
    expect(tool.step.value).toBe('draw')
    tool.otherPhoto()
    await nextTick()
    expect([tool.step.value, tool.targetNumber.value]).toEqual(['find', 1])
    await right(WALL[0])
    expect(store.lines[0].vertices[0].marks.map((m) => m.imageId).sort()).toEqual(['a', 'b', 'c'])
  })

  it('finishes a line, starts the next of the same kind, and goes on with an earlier one', async () => {
    await start()
    tool.setKind('polygon')
    await left(WALL[0])
    tool.back()
    expect(tool.line.value).toBeNull()
    await left(WALL[1])
    expect(store.lines.map((l) => [l.kind, l.vertices.length])).toEqual([
      ['polygon', 1],
      ['polygon', 1],
    ])
    // In a photo the line is marked in.
    tool.showLeft('c')
    tool.selectLine(store.lines[0].id)
    expect(tool.leftId.value).toBe('a')
    tool.selectLine(store.lines[0].id)
    expect(tool.line.value).toBeNull()
    tool.back()
    expect(tabs.closed).toBe(1)
  })

  it('moves a dragged mark, and says which point is uncertain and why', async () => {
    await start()
    for (const P of WALL) {
      await left(P)
      await right(P)
    }
    await solved()
    expect(tool.noted.value).toBeNull()
    const id = store.lines[0].vertices[1].id
    tool.selectVertex(id)
    const at = seen('a', WALL[1])
    tool.moveMark({ id, imageId: 'a', px: at.px, py: at.py + 30 })
    tool.selectVertex(id)
    await vi.waitFor(() => expect(tool.noted.value).toMatchObject({ n: 2, state: 'weak', chosen: false }))
    expect(tool.noted.value.why.key).toBe('digitize3d.why.rms')
  })

  it('moves the lines with a new alignment, keeping the marks', async () => {
    await start()
    for (const P of WALL) {
      await left(P)
      await right(P)
    }
    await solved()
    const marks = JSON.stringify(store.lines)
    // The same photos in a model twice the size.
    align(2)
    await vi.waitFor(() => expect(tool.lineRow.value.length.length).toBeCloseTo(2, 6))
    expect(JSON.stringify(store.lines)).toBe(marks)
  })
})
