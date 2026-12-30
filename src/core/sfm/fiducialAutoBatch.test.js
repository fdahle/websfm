// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from 'vitest'
import {
  refineAutoBatch,
  withHandMarks,
  frameThroughMarks,
  genericDetection,
  FRAME_INSET_FRAC,
} from './fiducialAutoBatch.js'
import { detectionConfidence } from './fiducialDetection.js'
import { CORNER_SLOTS } from './fiducialModel.js'

// A flight of 1,000 × 800 px scans, each shifted by k px, with a mark in every corner.
const W = 1000,
  H = 800
const truth = (k) => ({
  'corner-tl': { x: 50 + k, y: 40 + k },
  'corner-tr': { x: 950 + k, y: 40 + k },
  'corner-br': { x: 950 + k, y: 760 + k },
  'corner-bl': { x: 50 + k, y: 760 + k },
})
// First pass: the true marks (q 0.8), less those named in `skip` ("k:slot").
function rows(n, skip = []) {
  return Array.from({ length: n }, (_, k) => ({
    id: `s${k}`,
    name: `scan ${k}`,
    out: {
      accepted: [],
      drafts: [],
      requested: 4,
      natW: W,
      natH: H,
      marks: Object.fromEntries(
        Object.entries(truth(k))
          .filter(([slot]) => !skip.includes(`${k}:${slot}`))
          .map(([slot, p]) => [slot, { ...p, q: 0.8 }]),
      ),
    },
  }))
}
// Patches with texture (an exemplar of constant patches has no variance), and a search
// that finds each mark where it truly is, unless named in `hide`.
const readPatches = vi.fn(async (_scan, pts, h) =>
  pts.map(() => Float32Array.from({ length: (2 * h + 1) ** 2 }, (_, j) => (j * 7) % 13)),
)
const searchFor =
  (hide = []) =>
  async (scan, items) =>
    items
      .filter((it) => !hide.includes(`${scan}:${it.slot}`))
      .map((it) => ({ slot: it.slot, ...truth(scan)[it.slot], score: 0.9 }))

describe('withHandMarks', () => {
  it('puts marks placed or accepted by hand over the first pass, on the slots asked for', () => {
    const r = rows(2)
    const kept = [
      [
        { slot: 'corner-tl', px: 1, py: 2, source: 'manual' },
        { slot: 'corner-tr', px: 3, py: 4, source: 'template', reviewed: false },
        { slot: 'side-top', px: 5, py: 6, source: 'manual' },
      ],
      [{ slot: 'corner-br', px: 7, py: 8, source: 'shape-review', reviewed: true }],
    ]
    const { perScan, byHand } = withHandMarks(r, kept, CORNER_SLOTS)
    expect(byHand).toBe(2)
    expect(perScan[0].marks['corner-tl']).toEqual({ x: 1, y: 2, q: 1 })
    expect(perScan[0].marks['corner-tr']).toEqual({ x: 950, y: 40, q: 0.8 })
    expect(perScan[0].marks).not.toHaveProperty('side-top')
    expect(perScan[1].marks['corner-br']).toEqual({ x: 7, y: 8, q: 1 })
    // The rows' own first pass is left as it was.
    expect(r[0].out.marks['corner-tl']).toEqual({ x: 50, y: 40, q: 0.8 })
  })
})

describe('frameThroughMarks', () => {
  const d = (slot, px, py) => ({ slot, px, py })
  it('is the rectangle through the marks, inset, when they reach all four sides', () => {
    expect(frameThroughMarks([d('corner-tl', 50, 40), d('corner-br', 950, 760)], 5)).toEqual({
      left: 55,
      right: 945,
      top: 45,
      bottom: 755,
      confidence: 1,
    })
    expect(frameThroughMarks([d('side-left', 50, 400), d('side-right', 950, 400)], 5)).toBe(null)
    expect(frameThroughMarks([d('corner-tl', 50, 40), d('corner-bl', 50, 760)], 5)).toBe(null)
  })
})

describe('refineAutoBatch', () => {
  it('turns the flight into template marks, sends a slot it cannot find to review, and frames each scan', async () => {
    const r = rows(4, ['2:corner-br'])
    const onLog = vi.fn()
    const out = await refineAutoBatch(r, {
      slots: CORNER_SLOTS,
      readPatches,
      search: searchFor(['2:corner-br']),
      onLog,
    })
    expect(out).toBe(r)
    expect(r[0].out.accepted.map((m) => m.slot).sort()).toEqual([...CORNER_SLOTS].sort())
    const tl = r[0].out.accepted.find((m) => m.slot === 'corner-tl')
    expect(tl).toEqual(genericDetection('corner-tl', { x: 50, y: 40 }, 'template', 0.9))
    expect(tl.confidence).toBe(detectionConfidence(0.9))
    // Scan 2's br: not found, listed for review where the layout puts it.
    expect(r[2].out.accepted.map((m) => m.slot)).not.toContain('corner-br')
    expect(r[2].out.drafts).toHaveLength(1)
    const miss = r[2].out.drafts[0]
    expect(miss).toMatchObject({ slot: 'corner-br', source: 'layout', confidence: 0, reason: 'missing-slot' })
    expect(Math.hypot(miss.px - 952, miss.py - 762)).toBeLessThan(3)
    // The frame through the marks, inset by its share of the long side.
    const inset = FRAME_INSET_FRAC * W
    expect(r[1].out.frame).toEqual({
      left: 51 + inset,
      right: 951 - inset,
      top: 41 + inset,
      bottom: 761 - inset,
      confidence: 1,
    })
    const levels = onLog.mock.calls.map(([m, l]) => [l, m.split(':')[0]])
    expect(levels).toEqual([
      ['info', 'Fiducial layout'],
      ['warn', 'Fiducial detection'],
    ])
    expect(onLog.mock.calls[1][0]).toMatch(/^Fiducial detection: 1 mark not found/)
  })

  it('with no scan of three marks that agree, sends the first pass to review', async () => {
    const skip = [0, 1, 2].flatMap((k) => [`${k}:corner-br`, `${k}:corner-bl`])
    const r = rows(3, skip)
    const onLog = vi.fn()
    await refineAutoBatch(r, { slots: CORNER_SLOTS, readPatches, search: searchFor(), onLog })
    expect(r.every((x) => x.out.accepted.length === 0)).toBe(true)
    expect(r[0].out.drafts.map((d) => [d.slot, d.source, d.reason])).toEqual([
      ['corner-tl', 'shape', 'weak-peak'],
      ['corner-tr', 'shape', 'weak-peak'],
    ])
    expect(r[0].out.drafts[0].confidence).toBe(detectionConfidence(0.8))
    expect(onLog).toHaveBeenCalledWith(expect.stringMatching(/no flight layout/), 'warn')
  })

  it('a scan marked by hand seeds the layout the first pass could not place', async () => {
    const skip = [0, 1, 2].flatMap((k) => [`${k}:corner-br`, `${k}:corner-bl`])
    const r = rows(3, skip)
    const t = truth(0)
    const kept = [
      [
        { slot: 'corner-br', px: t['corner-br'].x, py: t['corner-br'].y, source: 'manual' },
        { slot: 'corner-bl', px: t['corner-bl'].x, py: t['corner-bl'].y, source: 'manual' },
      ],
    ]
    const onLog = vi.fn()
    await refineAutoBatch(r, { slots: CORNER_SLOTS, kept, readPatches, search: searchFor(), onLog })
    expect(onLog.mock.calls[0]).toEqual([
      'Fiducial detection: 2 marks placed or accepted by hand join the flight',
      'info',
    ])
    for (const x of r) expect(x.out.accepted).toHaveLength(4)
  })

  it('returns null when cancelled during the flight', async () => {
    let stop = false
    const out = await refineAutoBatch(rows(3), {
      slots: CORNER_SLOTS,
      readPatches,
      search: async (...a) => {
        stop = true
        return searchFor()(...a)
      },
      cancelled: () => stop,
    })
    expect(out).toBe(null)
  })
})
