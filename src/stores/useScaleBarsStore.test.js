// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useScaleBarsStore } from './useScaleBarsStore.js'
import { useGcpsStore } from './useGcpsStore.js'
import { useConsoleEnv } from '../composables/useConsoleEnv.js'

let store
beforeEach(() => {
  setActivePinia(createPinia())
  store = useScaleBarsStore()
})

describe('adding a scale bar', () => {
  it('stores its length and accuracy in metres', () => {
    store.addBar({ knownDistance: 250, unit: 'mm', accuracy: 2 })
    expect(store.bars[0]).toMatchObject({ knownDistanceM: 0.25, accuracyM: 0.002, displayUnit: 'mm' })
  })

  it('a length or accuracy that is not a positive number is none entered, as when it is edited', () => {
    for (const bad of [0, -5, NaN, Infinity, null, '', 'abc']) {
      const id = store.addBar({ knownDistance: bad, accuracy: bad })
      const bar = store.bars.find((b) => b.id === id)
      expect([bar.knownDistanceM, bar.accuracyM], String(bad)).toEqual([null, null])
      store.updateBar(id, { knownDistance: 2 })
      store.updateBar(id, { knownDistance: bad })
      expect(bar.knownDistanceM, String(bad)).toBeNull()
    }
  })
})

describe('scalebar add in the console', () => {
  function env() {
    const gcps = useGcpsStore()
    const [a, b] = ['A', 'B'].map((name) => ({ id: gcps.addGcp({ name, role: 'marker' }), name }))
    const { edit } = useConsoleEnv({
      dispatch: vi.fn(),
      commandState: { value: {} },
      workflowRunner: { pause: { value: null }, running: { value: false } },
      matchStats: { value: {} },
    })
    return { edit, a, b }
  }

  it('refuses the same point twice and a length that is not positive', () => {
    const { edit, a, b } = env()
    expect(edit('scalebar', 'add', [a, a, 2, 'm'])).toMatchObject({
      level: 'error',
      text: expect.stringMatching(/two different/),
    })
    for (const length of [0, -1])
      expect(edit('scalebar', 'add', [a, b, length, 'm'])).toMatchObject({
        level: 'error',
        text: expect.stringMatching(/greater than zero/),
      })
    expect(store.bars).toEqual([])
    edit('scalebar', 'add', [a, b, 2, 'cm'])
    expect(store.bars).toHaveLength(1)
    expect(store.bars[0].knownDistanceM).toBeCloseTo(0.02, 12)
  })
})
