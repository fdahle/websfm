// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A photo's mask layers in the store (core/mask.js ▸ Layers): rules and files make the
// base, painting by hand stays on top of it, and the mask every run reads is the two
// together. The pixel work runs on the workers; here a mask is a set of masked pixels
// and a painted layer two sets (painted out, painted in), so the store's bookkeeping is
// what is tested. The pixel rules themselves are tested in core/mask.test.js.
const fake = (props) => ({ ...props, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) })
const mask = (...px) => fake({ px: new Set(px) })
const pxOf = (m) => [...(m?.px ?? [])].sort((a, b) => a - b)

// A worker call a test makes fail: set `fail.paint` or `fail.compose` to an Error.
const fail = vi.hoisted(() => ({ paint: null, compose: null }))

vi.mock('../workers/computeClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  // The painted layer that turns `base` into `m`, or null when they agree.
  maskPaintLayer: async (m, base) => {
    if (fail.paint) throw fail.paint
    const a = new Set(m?.px ?? [])
    const b = new Set(base?.px ?? [])
    const out = [...a].filter((p) => !b.has(p))
    const inn = [...b].filter((p) => !a.has(p))
    return out.length || inn.length ? fake({ out: new Set(out), in: new Set(inn) }) : null
  },
  // The mask a base and a painted layer make, or null when nothing is masked.
  maskCompose: async (base, paint) => {
    if (fail.compose) throw fail.compose
    const px = new Set(base?.px ?? [])
    for (const p of paint?.out ?? []) px.add(p)
    for (const p of paint?.in ?? []) px.delete(p)
    return px.size ? fake({ px }) : null
  },
}))

const opfs = await import('../utils/opfs.js')
const { useImagesStore } = await import('./useImagesStore.js')
const { useProjectsStore } = await import('./useProjectsStore.js')
const { useLog } = await import('../composables/useLog.js')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function storeWithPhoto(record = {}) {
  const projects = useProjectsStore()
  projects.persistenceAvailable = false
  projects.projects = [{ id: 'project-1', name: 'test', sceneType: 'object' }]
  projects.currentProjectId = 'project-1'
  vi.spyOn(opfs, 'loadImageBlob').mockResolvedValue(new Blob(['pixels'], { type: 'image/jpeg' }))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mask')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
  const store = useImagesStore()
  await store.restoreImages(
    [
      {
        id: 'image-1',
        uuid: 'uuid-1',
        name: 'photo.jpg',
        meta: { width: 100, height: 80 },
        kpStatus: 'idle',
        kpCount: 0,
        ...record,
      },
    ],
    'project-1',
  )
  return { store, img: () => store.images[0] }
}

describe('mask layers', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
    fail.paint = null
    fail.compose = null
  })

  it('rules run again replace their own part and keep what was painted by hand', async () => {
    const { store, img } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1, 2, 3)) // a rule: a border
    expect(store.hasMaskPaint(img())).toBe(false)
    // By hand: 9 masked, 2 kept.
    await store.paintMask('image-1', mask(1, 3, 9))
    expect(store.hasMaskPaint(img())).toBe(true)
    expect(pxOf(store.maskBaseOf(img()))).toEqual([1, 2, 3])
    // The rule again, now wider: replaces the border; 9 stays masked and 2 kept.
    await store.updateMask('image-1', mask(1, 2, 3, 4))
    expect(pxOf(img().mask.blob)).toEqual([1, 3, 4, 9])
    expect(pxOf(store.maskBaseOf(img()))).toEqual([1, 2, 3, 4])
  })

  it('painting back to the base leaves no painting', async () => {
    const { store, img } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1, 2))
    await store.paintMask('image-1', mask(1, 2, 5))
    expect(store.hasMaskPaint(img())).toBe(true)
    await store.paintMask('image-1', mask(1, 2))
    expect(store.hasMaskPaint(img())).toBe(false)
    expect(pxOf(img().mask.blob)).toEqual([1, 2])
  })

  it('edits kept in memory while mask edit is open count when a rule runs meanwhile', async () => {
    const { store, img } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1))
    await store.paintMask('image-1', mask(1, 7), false) // not saved yet
    await store.updateMask('image-1', mask(2))
    expect(pxOf(img().mask.blob)).toEqual([2, 7])
  })

  it('a painting that fails to save says so, and is kept for the next save', async () => {
    const { store, img } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1))
    fail.paint = new Error('worker lost')
    await store.paintMask('image-1', mask(1, 7)) // resolves: the failure is logged
    const { entries } = useLog()
    const last = entries.value[entries.value.length - 1]
    expect(last.level).toBe('error')
    expect(last.message).toBe('Saving the mask of photo.jpg failed: worker lost')
    expect(pxOf(img().mask.blob)).toEqual([1, 7])
    // The next rule works the painting out: 7 stays masked on the new base.
    fail.paint = null
    await store.updateMask('image-1', mask(2))
    expect(pxOf(img().mask.blob)).toEqual([2, 7])
  })

  it("a painted photo's mask that cannot be composed fails the rule's write", async () => {
    const { store } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1))
    await store.paintMask('image-1', mask(1, 7))
    fail.compose = new Error('worker lost')
    await expect(store.updateMask('image-1', mask(2))).rejects.toThrow('worker lost')
  })

  it('Clear takes every layer away', async () => {
    const { store, img } = await storeWithPhoto()
    await store.updateMask('image-1', mask(1))
    await store.paintMask('image-1', mask(1, 2))
    store.clearMask('image-1')
    expect(img().mask).toBeNull()
    expect(store.hasMaskPaint(img())).toBe(false)
    expect(store.maskBaseOf(img())).toBeNull()
  })

  it('saves the layers beside the mask, and the record says which there are', async () => {
    const { store } = await storeWithPhoto()
    const projects = useProjectsStore()
    projects.persistenceAvailable = true
    const write = vi.spyOn(opfs, 'writeProject').mockResolvedValue(undefined)
    vi.spyOn(opfs, 'updateProject').mockResolvedValue(undefined)
    vi.spyOn(opfs, 'saveMask').mockResolvedValue(undefined)
    const layer = vi.spyOn(opfs, 'saveMaskLayer').mockResolvedValue(undefined)
    await store.updateMask('image-1', mask(1))
    expect(layer).not.toHaveBeenCalled() // unpainted: the mask is its base
    await store.paintMask('image-1', mask(1, 2))
    await settle()
    expect(layer.mock.calls.map((c) => [c[2], !!c[3]])).toEqual([
      ['base', true],
      ['paint', true],
    ])
    await new Promise((resolve) => setTimeout(resolve, 600)) // the debounced project save
    expect(write.mock.calls.at(-1)[1].images[0]).toMatchObject({ hasMask: true, maskPaint: true, maskBase: true })
  })

  it('a project reopened brings its painting back', async () => {
    vi.spyOn(opfs, 'loadMaskFile').mockResolvedValue(mask(1, 2))
    const load = vi
      .spyOn(opfs, 'loadMaskLayerFile')
      .mockImplementation(async (_p, _u, layer) =>
        layer === 'base' ? mask(1) : fake({ out: new Set([2]), in: new Set() }),
      )
    const { store, img } = await storeWithPhoto({ hasMask: true, maskPaint: true, maskBase: true })
    expect(load.mock.calls.map((c) => c[2]).sort()).toEqual(['base', 'paint'])
    expect(store.hasMaskPaint(img())).toBe(true)
    expect(pxOf(store.maskBaseOf(img()))).toEqual([1])
    // A rule run now keeps the painted pixel.
    await store.updateMask('image-1', mask(3))
    expect(pxOf(img().mask.blob)).toEqual([2, 3])
  })
})
