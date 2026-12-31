// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useVectors3dStore } from './useVectors3dStore.js'
import { useImagesStore } from './useImagesStore.js'
import { useLog } from '../composables/useLog.js'
import { useConsoleEnv } from '../composables/useConsoleEnv.js'
import { EDITS, parseEditArgs } from '../core/help/consoleEdits.js'
import { splitArgs } from '../core/help/console.js'

let store
beforeEach(() => {
  setActivePinia(createPinia())
  store = useVectors3dStore()
  useImagesStore().images = ['IMG 1.jpg', 'IMG 2.jpg'].map((name, i) => ({
    id: `i${i + 1}`,
    uuid: `u${i + 1}`,
    name,
    meta: { width: 4000, height: 3000 },
  }))
})
const shape = () => store.lines.map((l) => [l.name, l.kind, l.vertices.map((v) => v.marks.map((m) => m.imageId))])

describe('marking', () => {
  it('starts a vertex, adds photos to it, and moves the mark a photo has', () => {
    const id = store.addLine()
    const v = store.setMark(id, null, { imageId: 'i1', px: 10, py: 20 })
    expect(store.setMark(id, v, { imageId: 'i2', px: 30, py: 40 })).toBe(v)
    store.setMark(id, v, { imageId: 'i1', px: 11, py: 21 })
    store.setMark(id, null, { imageId: 'i1', px: 50, py: 60 })
    expect(shape()).toEqual([['Line 1', 'line', [['i1', 'i2'], ['i1']]]])
    expect(store.lines[0].vertices[0].marks[0]).toEqual({ imageId: 'i1', px: 11, py: 21 })
  })

  it('takes nothing for a line or vertex that is not there, or a place that is no number', () => {
    const id = store.addLine()
    expect(store.setMark('x', null, { imageId: 'i1', px: 1, py: 1 })).toBeNull()
    expect(store.setMark(id, 'x', { imageId: 'i1', px: 1, py: 1 })).toBeNull()
    expect(store.setMark(id, null, { imageId: 'i1', px: NaN, py: 1 })).toBeNull()
    expect(shape()).toEqual([['Line 1', 'line', []]])
  })

  it('removes a mark, and the vertex with its last one', () => {
    const id = store.addLine({ kind: 'polygon' })
    const v = store.setMark(id, null, { imageId: 'i1', px: 1, py: 1 })
    store.setMark(id, v, { imageId: 'i2', px: 1, py: 1 })
    expect(store.removeMark(id, v, 'i1')).toBe(true)
    expect(shape()).toEqual([['Polygon 1', 'polygon', [['i2']]]])
    expect(store.removeMark(id, v, 'i1')).toBe(false)
    store.removeMark(id, v, 'i2')
    expect(shape()).toEqual([['Polygon 1', 'polygon', []]])
  })
})

describe('in the console', () => {
  const env = () =>
    useConsoleEnv({
      dispatch: vi.fn(),
      commandState: { value: {} },
      workflowRunner: { pause: { value: null }, running: { value: false } },
      matchStats: { value: {} },
    })
  const spec = EDITS.find((e) => e.noun === 'line3d')
  function run(line) {
    const { items, edit } = env()
    const [, action, ...tokens] = splitArgs(line)
    const parsed = parseEditArgs(spec, action, tokens, items)
    if (parsed.error) return parsed.error
    return edit('line3d', action, parsed.args)
  }

  it('does what the mouse does, by typed lines', () => {
    run('line3d add "North ridge" polygon')
    run('line3d mark "North ridge" 1 "IMG 1.jpg" 100.5 200')
    run('line3d mark "North ridge" 1 "IMG 2.jpg" 110 210')
    run('line3d mark "North ridge" 2 "IMG 2.jpg" 300 210')
    run('line3d kind "North ridge" line')
    run('line3d rename "North ridge" Ridge')
    expect(shape()).toEqual([['Ridge', 'line', [['i1', 'i2'], ['i2']]]])
    expect(store.lines[0].vertices[0].marks[0]).toEqual({ imageId: 'i1', px: 100.5, py: 200 })
    run('line3d unmark Ridge 1 "IMG 1.jpg"')
    run('line3d remove-vertex Ridge 2')
    expect(shape()).toEqual([['Ridge', 'line', [['i2']]]])
    run('line3d remove Ridge')
    expect(shape()).toEqual([])
  })

  it('refuses a vertex that would leave a gap, and a pixel outside the photo', () => {
    run('line3d add Ridge')
    for (const bad of ['3 "IMG 1.jpg" 1 1', '0 "IMG 1.jpg" 1 1', '1.5 "IMG 1.jpg" 1 1', '1 "IMG 1.jpg" 4001 1'])
      expect(run(`line3d mark Ridge ${bad}`), bad).toMatchObject({ level: 'error' })
    expect(shape()).toEqual([['Ridge', 'line', []]])
  })

  it('logs the line that repeats an edit made by hand', () => {
    const id = store.addLine({ name: 'Kerb' })
    store.setMark(id, null, { imageId: 'i1', px: 12.3456, py: 7 })
    const last = useLog().entries.value.at(-1)
    expect(last.command).toBe('line3d mark Kerb 1 "IMG 1.jpg" 12.35 7')
  })
})
