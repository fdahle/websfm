// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  batchSuspects,
  templateDonors,
  retryPredictions,
  mergeRetry,
  refineSpotBatch,
  RETRY_MIN_SCORE,
  RETRY_RADIUS_FRAC,
} from './fiducialBatch.js'

// Eight marks (corners and sides) of a 1000 × 800 scan, as a share of the scan: four
// opposite pairs, so the shape check can tell which pair is broken.
const CORNERS = {
  'corner-tl': [0.1, 0.1],
  'corner-tr': [0.9, 0.1],
  'corner-bl': [0.1, 0.9],
  'corner-br': [0.9, 0.9],
  'side-top': [0.5, 0.1],
  'side-bottom': [0.5, 0.9],
  'side-left': [0.1, 0.5],
  'side-right': [0.9, 0.5],
}
const W = 1000,
  H = 800
function scan(id, { skip = [], move = {}, confidence = 0.8 } = {}) {
  const accepted = Object.entries(CORNERS)
    .filter(([slot]) => !skip.includes(slot))
    .map(([slot, [x, y]]) => {
      const [dx, dy] = move[slot] ?? [0, 0]
      return { slot, px: x * W + dx, py: y * H + dy, confidence, source: 'spot' }
    })
  return { id, name: `scan ${id}`, out: { accepted, drafts: [], requested: 8, frame: null, natW: W, natH: H } }
}

describe('templateDonors', () => {
  it('takes the most confident unsuspected mark per slot and the slot positions as shares', () => {
    const rows = [scan('a', { confidence: 0.6 }), scan('b', { confidence: 0.9 }), scan('c', { confidence: 0.95 })]
    const { donors, normBySlot } = templateDonors(rows, new Set(['c|corner-tl']))
    expect(donors.get('corner-tl').row.id).toBe('b') // c's is a suspect
    expect(donors.get('corner-br').row.id).toBe('c')
    expect(normBySlot.get('corner-tl')).toHaveLength(2)
    expect(normBySlot.get('corner-br')[0]).toEqual({ x: 0.9, y: 0.9 })
  })
})

describe('retryPredictions', () => {
  it('searches a missing slot at the batch-median share of this scan', () => {
    const row = scan('x', { skip: ['corner-tr'] })
    row.out.natW = 2000 // a larger scan: the shares scale to it
    row.out.natH = 1600
    const normBySlot = new Map([
      [
        'corner-tr',
        [
          { x: 0.9, y: 0.1 },
          { x: 0.92, y: 0.12 },
          { x: 0.5, y: 0.5 },
        ],
      ],
    ])
    const p = retryPredictions(row, [{ fidId: 'corner-tr' }, { fidId: 'corner-tl' }], normBySlot)
    expect(p).toEqual([{ fidId: 'corner-tr', px: 0.9 * 2000, py: 0.12 * 1600, radius: RETRY_RADIUS_FRAC * 2000 }])
  })
})

describe('mergeRetry', () => {
  it('keeps hits from the threshold up, as template marks, and clears their drafts', () => {
    const row = scan('x', { skip: ['corner-tr', 'corner-bl'] })
    row.out.drafts = [{ slot: 'corner-tr' }, { slot: 'corner-bl' }]
    mergeRetry(
      row,
      [
        { fidId: 'corner-tr', px: 900, py: 80, score: RETRY_MIN_SCORE },
        { fidId: 'corner-bl', px: 100, py: 720, score: RETRY_MIN_SCORE - 0.01 },
      ],
      'cross',
    )
    const tr = row.out.accepted.find((d) => d.slot === 'corner-tr')
    expect(tr).toMatchObject({ source: 'template', family: 'cross', reviewed: false })
    expect(row.out.accepted.some((d) => d.slot === 'corner-bl')).toBe(false)
    expect(row.out.drafts).toEqual([{ slot: 'corner-bl' }])
  })
})

describe('refineSpotBatch', () => {
  const flight = () => [
    scan('a'),
    scan('b', { skip: ['corner-tr'] }),
    scan('c'),
    scan('d', { move: { 'corner-bl': [0, -150] } }), // a hit on something else, 150 px off
    scan('e'),
  ]

  it('retries a missing slot with the donors’ templates and demotes a batch outlier', async () => {
    const rows = flight()
    const crops = [],
      retries = []
    const out = await refineSpotBatch(rows, {
      family: 'cross',
      cropTemplates: async (row, d) => {
        crops.push(`${row.id}|${d.slot}`)
        return [{ fidId: d.slot }]
      },
      retry: async (row, templates, predictions) => {
        retries.push({ id: row.id, predictions })
        return predictions.map((p) => ({ fidId: p.fidId, px: p.px + 1, py: p.py, score: 0.9 }))
      },
    })
    expect(out).toBe(rows)
    // The outlier is no donor: its slot's template comes from an agreeing scan.
    expect(crops).toHaveLength(8)
    expect(crops).not.toContain('d|corner-bl')
    // Only the scan missing a slot is searched again, at the batch position.
    expect(retries).toEqual([
      { id: 'b', predictions: [{ fidId: 'corner-tr', px: 900, py: 80, radius: RETRY_RADIUS_FRAC * W }] },
    ])
    expect(rows[1].out.accepted.find((d) => d.slot === 'corner-tr')).toMatchObject({ px: 901, source: 'template' })
    const d = rows[3]
    expect(d.out.accepted.map((x) => x.slot)).not.toContain('corner-bl')
    // The moved mark disagrees with the batch; its opposite partner goes to review with
    // it, for the broken pair (the batch label wins where both checks fire).
    expect(d.out.drafts.map((x) => [x.slot, x.reason])).toEqual([
      ['corner-tr', 'shape-inconsistent'],
      ['corner-bl', 'batch-outlier'],
    ])
    expect(d.out.accepted).toHaveLength(6)
    // The others keep all eight.
    for (const r of [rows[0], rows[1], rows[2], rows[4]]) expect(r.out.accepted).toHaveLength(8)
  })

  it('judges the same rows the same whatever order they come in', async () => {
    const io = {
      family: 'cross',
      cropTemplates: async (row, d) => [{ fidId: d.slot }],
      retry: async (row, t, predictions) => predictions.map((p) => ({ ...p, score: 0.9 })),
    }
    const fwd = await refineSpotBatch(flight(), io)
    const rev = await refineSpotBatch(flight().reverse(), io)
    const view = (rows) =>
      Object.fromEntries(
        rows.map((r) => [
          r.id,
          r.out.accepted
            .map((x) => x.slot)
            .sort()
            .join(','),
        ]),
      )
    expect(view(rev)).toEqual(view(fwd))
  })

  it('stops with null when cancelled, and goes on past a failed crop or retry', async () => {
    let calls = 0
    const cancelled = await refineSpotBatch(flight(), {
      family: 'cross',
      cancelled: () => ++calls > 1,
      cropTemplates: async (row, d) => [{ fidId: d.slot }],
      retry: async () => [],
    })
    expect(cancelled).toBeNull()

    const logs = []
    const rows = flight()
    const out = await refineSpotBatch(rows, {
      family: 'cross',
      onLog: (m, l) => logs.push([l, m]),
      cropTemplates: async (row, d) => {
        if (d.slot === 'corner-tl') throw new Error('decode failed')
        return [{ fidId: d.slot }]
      },
      retry: async () => {
        throw new Error('worker lost')
      },
    })
    expect(out).toBe(rows)
    expect(logs).toContainEqual(['warn', expect.stringMatching(/donor crop failed: decode failed$/)])
    expect(logs).toContainEqual(['warn', 'scan b: anonymous template retry failed: worker lost'])
    // The batch checks still ran.
    expect(rows[3].out.drafts.find((x) => x.slot === 'corner-bl').reason).toBe('batch-outlier')
  })

  it('names its suspects by image and slot', () => {
    expect([...batchSuspects(flight()).keys].sort()).toEqual(['d|corner-bl', 'd|corner-tr'])
  })
})
