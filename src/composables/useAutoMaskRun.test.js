// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Masks ▸ Rules' preview beside its run (useAutoMaskRun.js): a preview writes nothing,
// the log included, and the rules it holds are let go before a run starts. A rule's
// cancel stops the compute pool's calls, so it is called only while a preview runs:
// closing the dialog just after Run must not stop the run. The rules themselves are
// stand-ins here; each is tested on its own.

// The content rule as a stand-in that logs as the real one does (through its target)
// and can be held open, so a test can act while a preview is in it.
const content = vi.hoisted(() => ({ hold: null, calls: [], cancels: 0, busy: false }))
vi.mock('./useContentMask.js', () => ({
  useContentMask: () => ({
    async maskContent(images, { target }) {
      if (content.busy) return null
      content.busy = true
      content.calls.push(target)
      try {
        target.log('Masks ▸ Colour and flat areas: 1 photo on 1 worker', 'info', 'Images')
        if (content.hold) await content.hold
        for (const img of images) await target.write(img, { masked: img.id })
        target.log('Masks ▸ Colour and flat areas: 1 photo masked', 'info', 'Images')
        return { masked: images.length, cleared: 0, skipped: 0, failed: 0 }
      } finally {
        content.busy = false
      }
    },
    cancel: () => content.cancels++,
  }),
}))
vi.mock('./useFrameMask.js', () => ({ useFrameMask: () => ({ maskFrame: vi.fn(), cancel: vi.fn() }) }))
vi.mock('./useTextMask.js', () => ({ OCR_MODEL_IDS: [], useTextMask: () => ({ maskText: vi.fn(), cancel: vi.fn() }) }))
vi.mock('../workers/computeClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  cancelRun: vi.fn(),
  maskCompose: async (base) => base,
}))

const { useImagesStore } = await import('../stores/useImagesStore.js')
const { useAutoMaskRun } = await import('./useAutoMaskRun.js')
const { useLog } = await import('./useLog.js')

// A request with only the colour rule on.
const REQ = {
  imageIds: ['image-1'],
  edges: 'off',
  sides: { top: 0, right: 0, bottom: 0, left: 0 },
  text: false,
  colour: 'dark',
  colourPick: '#000000',
  colourTolerance: 10,
  colourEdge: true,
  colourGrow: 0,
  flat: false,
  existing: 'replace',
}

const progress = () => ({
  open: vi.fn(() => true), // the card was free (usePipeline openIfFree)
  report: vi.fn(),
  close: vi.fn(async () => {}),
  aborted: ref(false),
})

function setup() {
  const store = useImagesStore()
  store.images.push({ id: 'image-1', name: 'photo.jpg', meta: { width: 100, height: 80 }, mask: null })
  const updateMask = vi.spyOn(store, 'updateMask').mockResolvedValue(undefined)
  vi.spyOn(store, 'maskBaseOf').mockReturnValue(null)
  return { store, updateMask, run: useAutoMaskRun(progress()) }
}

const linesSince = (n) => useLog().entries.value.slice(n)

describe('Masks ▸ Rules: the preview and the run', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.assign(content, { hold: null, calls: [], cancels: 0, busy: false })
  })

  it('a preview writes no mask, and its lines are Detail only', async () => {
    const { updateMask, run } = setup()
    const n = useLog().entries.value.length
    expect(await run.previewAutoMask(REQ, 'image-1')).toEqual({ masked: 'image-1' })
    expect(updateMask).not.toHaveBeenCalled()
    const lines = linesSince(n)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every((l) => l.level === 'debug')).toBe(true)
  })

  it('a run writes its masks and logs its record', async () => {
    const { updateMask, run } = setup()
    const n = useLog().entries.value.length
    await run.runAutoMask(REQ)
    expect(updateMask).toHaveBeenCalledWith('image-1', { masked: 'image-1' })
    expect(linesSince(n).some((l) => l.level === 'success')).toBe(true)
  })

  it('closing the dialog with no preview running stops no rule', () => {
    const { run } = setup()
    run.cancelPreview()
    expect(content.cancels).toBe(0)
  })

  it('a run started while a preview is in the rules stops the preview and runs whole', async () => {
    const { updateMask, run } = setup()
    let release
    content.hold = new Promise((r) => (release = r))
    const preview = run.previewAutoMask(REQ, 'image-1')
    await vi.waitFor(() => expect(content.calls).toHaveLength(1))
    const done = run.runAutoMask(REQ)
    await vi.waitFor(() => expect(content.cancels).toBe(1))
    content.hold = null
    release()
    expect(await preview).toBeUndefined()
    await done
    // The run's own pass, not refused as busy and reported as cancelled.
    expect(content.calls).toHaveLength(2)
    expect(updateMask).toHaveBeenCalledWith('image-1', { masked: 'image-1' })
  })
})
