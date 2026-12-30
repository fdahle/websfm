// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { replayOrder, replaySeconds, replayStep } from './replay.js'

// Points as SparsePoints lay them out: each point's views are cameras (vcam indexes
// viewUuids) from vstart[i] to vstart[i + 1].
function pts(viewLists, viewUuids) {
  const vstart = [0]
  const vcam = []
  for (const list of viewLists) {
    for (const u of list) vcam.push(viewUuids.indexOf(u))
    vstart.push(vcam.length)
  }
  return { length: viewLists.length, viewUuids, vstart: Uint32Array.from(vstart), vcam: Uint32Array.from(vcam) }
}

describe('replayOrder', () => {
  const uuids = ['a', 'b', 'c', 'd']
  it('shows a point once its second camera is in, in the order the cameras came', () => {
    const p = pts(
      [
        ['c', 'd'], // second camera d: step 3
        ['a', 'b'], // step 1
        ['b', 'c', 'a'], // a and b: step 1
        ['a', 'c'], // step 2
        ['d'], // one camera only: with the last
      ],
      ['a', 'b', 'c', 'd'],
    )
    const { order, counts } = replayOrder(uuids, p)
    expect([...counts]).toEqual([0, 2, 3, 5])
    // Stable within a step: 1 before 2.
    expect([...order]).toEqual([1, 2, 3, 0, 4])
  })
  it('ignores views of cameras outside the model', () => {
    const p = pts([['x', 'a', 'b']], ['x', 'a', 'b'])
    const { counts } = replayOrder(['a', 'b'], p)
    expect([...counts]).toEqual([0, 1])
  })
  it('copes with an empty model', () => {
    const { order, counts } = replayOrder([], pts([], []))
    expect(order.length).toBe(0)
    expect(counts.length).toBe(1)
  })
})

describe('replay pace', () => {
  it('takes 4 to 12 seconds', () => {
    expect(replaySeconds(4)).toBe(4)
    expect(replaySeconds(30)).toBe(7.5)
    expect(replaySeconds(5000)).toBe(12)
  })
  it('starts with the seed pair, ends with every photo, and never goes back', () => {
    const C = 42,
      S = replaySeconds(C)
    expect(replayStep(0, C, S)).toBe(2)
    expect(replayStep(S - 0.5, C, S)).toBe(C)
    expect(replayStep(S + 3, C, S)).toBe(C)
    let last = 0
    for (let t = 0; t <= S; t += 0.05) {
      const k = replayStep(t, C, S)
      expect(k).toBeGreaterThanOrEqual(last)
      last = k
    }
    expect(replayStep(1, 2, 4)).toBe(2)
  })
})
