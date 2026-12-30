// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { exportKeepMask, keptInRegion, regionClassCounts } from './exportFilter.js'
import { selectPoints } from './cloudEdit.js'

// Six points along x = 0…5, classes ground, ground, building, vegetation, ground, noise.
const cloud = () => ({
  count: 6,
  pos: Float64Array.from({ length: 18 }, (_, i) => (i % 3 === 0 ? i / 3 : 0)),
  col: Uint8Array.from({ length: 18 }, (_, i) => i),
  attributes: { classification: Uint8Array.from([2, 2, 6, 5, 2, 7]) },
})

describe('exportKeepMask', () => {
  it('writes every point when nothing is left out', () => {
    expect(exportKeepMask(cloud())).toBeNull()
    // Classes to leave out, but no classification: nothing to filter by.
    expect(exportKeepMask({ count: 2, pos: new Float64Array(6) }, { excludeClasses: [2] })).toBeNull()
  })

  it('leaves out the unticked classes, and the points outside the Region', () => {
    const c = cloud()
    const m = exportKeepMask(c, { excludeClasses: [7, 6] })
    expect([...m.keep]).toEqual([1, 1, 0, 1, 1, 0])
    expect(m).toMatchObject({ kept: 4, byClass: 2, byRegion: 0 })
    const region = { min: [0.5, -1, -1], max: [4.5, 1, 1] }
    const both = exportKeepMask(c, { excludeClasses: [6], region })
    expect([...both.keep]).toEqual([0, 1, 0, 1, 1, 0])
    expect(both).toMatchObject({ kept: 3, byClass: 1, byRegion: 2 })
    // The subset carries its colours and classes along.
    const sub = selectPoints(c, both.keep, both.kept)
    expect([...sub.attributes.classification]).toEqual([2, 5, 2])
    expect([...sub.pos.filter((_, i) => i % 3 === 0)]).toEqual([1, 3, 4])
    expect([...sub.col.subarray(0, 3)]).toEqual([3, 4, 5])
  })
})

describe('regionClassCounts', () => {
  const region = { min: [0.5, -1, -1], max: [4.5, 1, 1] }
  it('counts what the export would write for every choice of classes, without another pass', () => {
    const c = cloud()
    const counts = regionClassCounts(c, region)
    expect(counts.inside).toBe(4)
    for (const excludeClasses of [[], [2], [6], [5, 6], [2, 5, 6, 7]]) {
      const m = exportKeepMask(c, { excludeClasses, region })
      expect(keptInRegion(counts, excludeClasses), String(excludeClasses)).toBe(m.kept)
    }
  })
  it('counts a cloud without classes, and an empty Region', () => {
    const plain = { count: 6, pos: cloud().pos }
    expect(keptInRegion(regionClassCounts(plain, region), [2])).toBe(4)
    expect(regionClassCounts(plain, { min: [9, 9, 9], max: [10, 10, 10] }).inside).toBe(0)
  })
})
