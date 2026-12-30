// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { quietTimer } from './quietTimer.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('quietTimer', () => {
  it('runs once things have been quiet for quietMs', () => {
    const fn = vi.fn()
    const t = quietTimer(fn, { quietMs: 800, maxWaitMs: 3000 })
    t.poke()
    vi.advanceTimersByTime(500)
    t.poke()
    vi.advanceTimersByTime(799)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(t.pending()).toBe(false)
  })

  it('runs within maxWaitMs under a steady stream of pokes', () => {
    const fn = vi.fn()
    const t = quietTimer(fn, { quietMs: 800, maxWaitMs: 3000, now: () => Date.now() })
    // A poke every 200 ms for 10 s: never 800 ms quiet.
    for (let ms = 0; ms < 10000; ms += 200) {
      t.poke()
      vi.advanceTimersByTime(200)
    }
    // At most every 3 s, so three or four times in 10 s, not never.
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('cancel disarms it', () => {
    const fn = vi.fn()
    const t = quietTimer(fn, { quietMs: 800, maxWaitMs: 3000 })
    t.poke()
    t.cancel()
    vi.advanceTimersByTime(5000)
    expect(fn).not.toHaveBeenCalled()
  })
})
