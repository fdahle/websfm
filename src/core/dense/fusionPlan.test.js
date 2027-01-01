// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { fuseDepthMaps } from './mvs.js'
import {
  boxedStreamedInput,
  guessedBoxedInput,
  planReadBytes,
  fusionPrepassSteps,
  mergeCellEstimates,
  planFusionSlabs,
  balancedFusionSlabs,
  runWithMaps,
} from './fusionPlan.js'

// Maps of varied depth (odd and even valid counts, holes), so the median's rank matters.
function maps(n = 5) {
  return Array.from({ length: n }, (_, j) => {
    const w = 24 + j,
      h = 20,
      px = w * h
    return {
      uuid: String(j),
      name: `img${j}`,
      width: w,
      height: h,
      K: { fx: 30 + j, fy: 30 + j, cx: w / 2, cy: h / 2 },
      R: [
        [1, 0, 0],
        [0, -1, 0],
        [0, 0, -1],
      ],
      t: [-j / 4, 0, 10],
      depth: Float32Array.from({ length: px }, (_, i) => (i % 7 === j ? 0 : 9 + ((i * 37 + j * 11) % 101) / 50)),
      cost: Float32Array.from({ length: px }, (_, i) => (i % 13) / 30),
      rgb: new Uint8Array(px * 3),
    }
  })
}

// The merge cell as it was computed before quickselect: sort every valid depth.
function sortedMergeCell(ms) {
  const gsds = []
  for (const m of ms) {
    const ds = [...m.depth].filter((d) => d > 0).sort((a, b) => a - b)
    if (ds.length) gsds.push(ds[ds.length >> 1] / m.K.fx)
  }
  gsds.sort((a, b) => a - b)
  return gsds[gsds.length >> 1]
}

describe('fusion plan', () => {
  it('picks the auto merge cell of the sorted median', () => {
    const ms = maps()
    const plan = fuseDepthMaps(ms, { planOnly: true })
    expect(plan.mergeCell).toBe(sortedMergeCell(ms))
  })

  it('reports progress per map read, ending near the whole plan', () => {
    const ms = maps(),
      calls = []
    fuseDepthMaps(ms, { planOnly: true }, () => {}, { onPlanProgress: (...a) => calls.push(a) })
    // Resident maps: valid counts, cost samples with the bounds (one read), cell estimate.
    expect(calls).toHaveLength(3 * ms.length)
    expect(calls[0]).toEqual([1, ms.length, 'Planning fusion (1/3): counting valid pixels', 1 / (3 * ms.length)])
    expect(calls.at(-1)[0]).toBe(ms.length)
    expect(calls.at(-1)[2]).toMatch(/^Planning fusion \(3\/3\)/)
    const f = calls.map((c) => c[3])
    expect(f.every((x, i) => i === 0 || x > f[i - 1])).toBe(true)
    expect(f.at(-1)).toBeLessThan(1)
  })

  it('a plan that tries coarser cells never shows its progress going back', () => {
    const ms = maps(),
      calls = []
    const need = fuseDepthMaps(ms, { memBudgetBytes: 1, autoStep: false }).refused.total
    fuseDepthMaps(ms, { planOnly: true, memBudgetBytes: Math.ceil(need * 0.4) }, () => {}, {
      onPlanProgress: (...a) => calls.push(a),
    })
    expect(calls.some((c) => c[2].includes('coarser cells'))).toBe(true)
    const f = calls.map((c) => c[3])
    expect(f.every((x, i) => i === 0 || x >= f[i - 1])).toBe(true)
    expect(f.at(-1)).toBeLessThan(1)
  })
})

// The cell estimate split over workers: each share's hash sample (at its own level) merged
// must be the single pass's — here with a cap low enough that the sample is thinned
// several levels, the case where the order cells arrive in could have mattered.
describe('mergeCellEstimates', () => {
  it('merges any split of the maps into the single pass, thinned levels included', () => {
    const ms = maps(9)
    const params = {
      cell: 0.004,
      step: 1,
      maxCost: 0.4,
      region: null,
      sampleCap: 40,
      tile: { axis: 0 },
      withCorners: true,
    }
    const opts = { sampleCap: params.sampleCap, tile: params.tile, withCorners: true }
    const part = (refs) => runWithMaps(fusionPrepassSteps(ms, refs, 'estimate', params), ms)
    const all = ms.map((_, i) => i)
    const one = mergeCellEstimates([part(all)], ms.length, opts)
    expect(one.level).toBeGreaterThan(2)
    for (const cuts of [[4], [1, 2], [3, 6, 8], [1, 2, 3, 4, 5, 6, 7, 8]]) {
      const bounds = [0, ...cuts, ms.length]
      const parts = bounds.slice(0, -1).map((a, k) => part(all.slice(a, bounds[k + 1])))
      expect(mergeCellEstimates(parts, ms.length, opts)).toEqual(one)
    }
  })
})

describe('boxedStreamedInput', () => {
  // Two 100×50 maps with octahedral normals (15 B/px of planes); the check holds 54 B per
  // pixel of the slab. Bins are 16 merge cells wide: [bin, pixels, …].
  const maps = [0, 1].map(() => ({ width: 100, height: 50, hasNormals: true, normalsOct: true }))
  const slabs = [
    { lo: 0, hi: 32 },
    { lo: 32, hi: 64 },
  ]
  const boxes = [
    [[0, 9, 0, 19], null], // 200 px of map 0
    [
      [10, 59, 0, 9], // 500 px of map 0
      [0, 99, 0, 49], // all 5,000 px of map 1
    ],
  ]
  it('charges the largest box: its planes and its pixels in the slab', () => {
    const bins = [Float64Array.from([0, 100, 1, 50, 2, 300]), Float64Array.from([3, 4000])]
    // slab 0 map 0: 200·15 + 150·54; slab 1 map 0: 500·15 + 300·54; slab 1 map 1: 5000·15 + 4000·54.
    expect(boxedStreamedInput(maps, boxes, bins, slabs)).toBe(5000 * 15 + 4000 * 54)
    // Without map 1's box, map 0's in slab 1 is the largest.
    expect(boxedStreamedInput(maps, [boxes[0], [boxes[1][0], null]], bins, slabs)).toBe(500 * 15 + 300 * 54)
  })
  it('counts every pixel of a box whose map has no bins, and no more than the box', () => {
    const bins = [Float64Array.from([0, 100, 1, 50, 2, 300]), null]
    expect(boxedStreamedInput(maps, boxes, bins, slabs)).toBe(5000 * (15 + 54))
    const many = [Float64Array.from([0, 9999]), null]
    expect(boxedStreamedInput(maps, [boxes[0], [null, null]], many, slabs)).toBe(200 * (15 + 54))
  })
})

describe('guessedBoxedInput', () => {
  // Two 100×50 maps with octahedral normals (15 B/px of planes); the check holds 54 B per
  // pixel of the slab. Bins are 16 merge cells wide: [bin, pixels, …].
  const maps = [0, 1].map(() => ({ width: 100, height: 50, hasNormals: true, normalsOct: true }))
  const slabs = [
    { lo: 0, hi: 32 },
    { lo: 32, hi: 64 },
  ]
  it("guesses a map's box in a slab as its share of the map's pixels there", () => {
    // Map 0: 1,000 pixels past the gates, 250 in slab 0, 750 in slab 1: its boxes a quarter
    // and three quarters of the map. Map 1 lies wholly in slab 1: the whole map.
    const bins = [Float64Array.from([0, 100, 1, 150, 2, 300, 3, 450]), Float64Array.from([3, 4000])]
    expect(guessedBoxedInput(maps, bins, slabs)).toBe(5000 * 15 + 4000 * 54)
    expect(guessedBoxedInput([maps[0]], [bins[0]], slabs)).toBe(3750 * 15 + 750 * 54)
    expect(guessedBoxedInput([maps[0]], [bins[0]], [slabs[0]])).toBe(1250 * 15 + 250 * 54)
  })
  it('charges a map without bins whole, and a map with no pixels in a slab nothing there', () => {
    expect(guessedBoxedInput([maps[0]], [null], [slabs[0]])).toBe(5000 * (15 + 54))
    expect(guessedBoxedInput([maps[0]], [Float64Array.from([3, 10])], [slabs[0]])).toBe(0)
  })
})

describe('planReadBytes', () => {
  // Two 100×50 maps (15 B/px of planes, a 4 B/px depth plane to compare with), map 0 over
  // cells 0…40, map 1 over 30…70.
  const maps = [0, 1].map(() => ({ width: 100, height: 50, hasNormals: true, normalsOct: true }))
  const lo = [0, 30],
    hi = [40, 70]
  it('reads each map once in one piece, and again in every slab it spans', () => {
    // One piece: each map read (5,000·15) and compared with the other (5,000·4).
    const one = 2 * (5000 * 15 + 5000 * 4)
    expect(planReadBytes(maps, lo, hi, [{ lo: -Infinity, hi: Infinity }])).toBe(one)
    // Two slabs cut at 35: both maps span both, so both are read twice.
    const two = [
      { lo: -Infinity, hi: 35 },
      { lo: 35, hi: Infinity },
    ]
    expect(planReadBytes(maps, lo, hi, two)).toBe(2 * one)
    // Cut at 20: map 1 lies in the second slab only, and the first compares map 0 with nothing.
    const apart = [
      { lo: -Infinity, hi: 20 },
      { lo: 20, hi: Infinity },
    ]
    expect(planReadBytes(maps, lo, hi, apart)).toBe(5000 * 15 + one)
    // A halo of 15 cells reaches map 1 from the first slab too.
    expect(planReadBytes(maps, lo, hi, apart, 15)).toBe(2 * one)
  })
  it('reads only a box where the plan reads boxes, and no more views than maxViews', () => {
    const boxes = [
      [
        [0, 9, 0, 9],
        [0, 99, 0, 49],
      ],
    ] // 100 px of map 0, all of map 1
    expect(planReadBytes(maps, lo, hi, [{ lo: -Infinity, hi: Infinity }], 0, { boxes })).toBe(
      100 * 15 + 5000 * 15 + 2 * 5000 * 4,
    )
    const three = [...maps, maps[0]]
    const all = planReadBytes(three, [0, 30, 0], [40, 70, 40], [{ lo: -Infinity, hi: Infinity }])
    const capped = planReadBytes(three, [0, 30, 0], [40, 70, 40], [{ lo: -Infinity, hi: Infinity }], 0, { maxViews: 1 })
    expect(all - capped).toBe(3 * 5000 * 4)
  })
})

describe('planFusionSlabs', () => {
  // A ragged histogram: runs of cell indices with gaps, counts 1…9.
  const hist = new Map()
  for (let ia = -40; ia < 400; ia++) if (ia % 37 < 29) hist.set(ia, 1 + ((ia * 7 + 3) % 9))
  const cellsIn = (lo, hi) => [...hist].reduce((n, [ia, c]) => n + (ia >= lo && ia < hi ? c : 0), 0)
  const total = cellsIn(-Infinity, Infinity)

  it.each([0, 3, 25])(
    'cuts every cell into one slab, and no accumulator past the cap with its halo: halo %i',
    (halo) => {
      const cap = 300
      const slabs = planFusionSlabs(hist, cap, halo)
      expect(slabs.length).toBeGreaterThan(2)
      expect(slabs[0].lo).toBe(-Infinity)
      expect(slabs.at(-1).hi).toBe(Infinity)
      for (let i = 1; i < slabs.length; i++) expect(slabs[i].lo).toBe(slabs[i - 1].hi)
      expect(slabs.reduce((n, s) => n + s.cells, 0)).toBe(total)
      for (const s of slabs) {
        expect(s.cells).toBe(cellsIn(s.lo, s.hi))
        expect(s.accCells).toBe(cellsIn(s.lo - halo, s.hi + halo))
        expect(s.accCells).toBeLessThanOrEqual(cap)
      }
    },
  )

  it('without a halo, a slab is cut only where the next cell index would pass the cap', () => {
    const cap = 300
    const slabs = planFusionSlabs(hist, cap)
    for (const s of slabs.slice(0, -1)) {
      expect(s.accCells).toBe(s.cells)
      const next = Math.min(...[...hist.keys()].filter((ia) => ia >= s.hi))
      expect(s.cells + hist.get(next)).toBeGreaterThan(cap)
    }
  })

  it('keeps one cell index over the cap as a slab of its own', () => {
    const slabs = planFusionSlabs(
      new Map([
        [0, 5],
        [1, 50],
        [2, 5],
      ]),
      10,
      1,
    )
    expect(slabs.map((s) => s.cells)).toEqual([5, 50, 5])
  })
})

describe('balancedFusionSlabs', () => {
  const hist = new Map()
  for (let ia = -40; ia < 400; ia++) if (ia % 37 < 29) hist.set(ia, 1 + ((ia * 7 + 3) % 9))
  const total = [...hist.values()].reduce((a, b) => a + b, 0)

  it.each([
    [2, 0],
    [4, 0],
    [4, 25],
    [3, 3],
  ])(
    '%i workers, halo %i: whole rounds, every accumulator within the cap, the cells spread evenly',
    (workers, halo) => {
      for (const cap of [total, 900, 400, 300, 200]) {
        const fewest = planFusionSlabs(hist, cap, halo)
        const slabs = balancedFusionSlabs(hist, cap, halo, workers)
        const rounds = Math.ceil(fewest.length / workers) * workers
        expect(slabs.length).toBeLessThanOrEqual(rounds)
        expect(slabs.reduce((n, s) => n + s.cells, 0)).toBe(total)
        // Within the cap, or what the fewest slabs reach where a halo alone passes it.
        const bound = Math.max(cap, ...fewest.map((s) => s.accCells))
        for (const s of slabs) expect(s.accCells).toBeLessThanOrEqual(bound)
        // Balanced, where the cap can be met: one cell less on the largest slab's
        // accumulator would need more slabs than the rounds allow.
        if (bound === cap) {
          const largest = Math.max(...slabs.map((s) => s.accCells))
          expect(planFusionSlabs(hist, largest - 1, halo).length).toBeGreaterThan(rounds)
        }
      }
    },
  )

  it('splits a greedy 3 + 1 into 4 even slabs for 4 workers', () => {
    const even = new Map(Array.from({ length: 100 }, (_, i) => [i, 10]))
    expect(planFusionSlabs(even, 300).map((s) => s.cells)).toEqual([300, 300, 300, 100])
    expect(balancedFusionSlabs(even, 300, 0, 4).map((s) => s.cells)).toEqual([250, 250, 250, 250])
    // One worker: the fewest slabs, as before.
    expect(balancedFusionSlabs(even, 300, 0, 1).map((s) => s.cells)).toEqual([250, 250, 250, 250])
  })
})
