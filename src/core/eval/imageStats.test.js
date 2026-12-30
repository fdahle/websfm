// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import {
  perImageResiduals,
  unregisteredReason,
  unregisteredReasonKind,
  unregisteredReasonCounts,
  leftOutPhotos,
  leftOutSummary,
  secondaryModelOf,
  imageResidualVectors,
} from './imageStats.js'
import { SPARSE_REPORT_TUNING } from '../tuning.js'
import { msg } from '../i18n/msg.js'
import { render } from '../i18n/index.js'
import { SparsePoints } from '../sfm/sparsePoints.js'

const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
const cam = {
  R: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
  K,
}

describe('perImageResiduals', () => {
  it('computes rms/median/max per camera', () => {
    const cameras = new Map([
      ['a', cam],
      ['b', cam],
    ])
    // Point at (0,0,10) projects to (500,400) in an identity camera.
    const pts = SparsePoints.fromRecords([
      {
        x: 0,
        y: 0,
        z: 10,
        viewsPx: new Map([
          ['a', [503, 404]],
          ['b', [500, 400]],
        ]),
      }, // a:5px b:0
      { x: 0, y: 0, z: 10, viewsPx: new Map([['a', [500, 400]]]) }, // a:0px
    ])
    const rows = perImageResiduals(cameras, pts)
    const a = rows.find((r) => r.uuid === 'a')
    const b = rows.find((r) => r.uuid === 'b')
    expect(a.nObs).toBe(2)
    expect(a.maxPx).toBeCloseTo(5, 6)
    expect(a.rmsPx).toBeCloseTo(Math.sqrt((25 + 0) / 2), 6)
    expect(b.nObs).toBe(1)
    expect(b.medianPx).toBeCloseTo(0, 6)
  })

  it('includes registered cameras with zero observations as null-stat rows', () => {
    const cameras = new Map([
      ['a', cam],
      ['lonely', cam],
    ])
    const pts = SparsePoints.fromRecords([{ x: 0, y: 0, z: 10, viewsPx: new Map([['a', [500, 400]]]) }])
    const rows = perImageResiduals(cameras, pts)
    const lonely = rows.find((r) => r.uuid === 'lonely')
    expect(lonely).toEqual({ uuid: 'lonely', nObs: 0, rmsPx: null, medianPx: null, maxPx: null })
    expect(rows).toHaveLength(2)
  })
})

describe('unregisteredReason', () => {
  it('orders reasons most-fundamental first', () => {
    const few = SPARSE_REPORT_TUNING.fewKeypoints
    expect(unregisteredReason({ disabled: true, kpCount: 0 })).toBe('disabled')
    expect(unregisteredReason({ kpCount: 0, degree: 0, componentIndex: 2 })).toBe('no features')
    expect(unregisteredReason({ kpCount: few - 1, degree: 0 })).toBe(`few features (${few - 1})`)
    expect(unregisteredReason({ kpCount: 500, degree: 0, componentIndex: 2, otherModel: 'B' })).toBe(
      'no accepted pairs',
    )
    expect(unregisteredReason({ kpCount: 500, degree: 4, componentIndex: 2, otherModel: 'Secondary sparse 1' })).toBe(
      'in "Secondary sparse 1"',
    )
    expect(unregisteredReason({ kpCount: 500, degree: 4, componentIndex: 2 })).toBe('disconnected (component 3)')
    expect(unregisteredReason({ kpCount: 500, degree: 4, componentIndex: 0 })).toBe('not placed (4 accepted pairs)')
  })
  it('the keypoint floor is a floor: at it, keypoints are not the reason', () => {
    const few = SPARSE_REPORT_TUNING.fewKeypoints
    expect(unregisteredReasonKind({ kpCount: few, degree: 3, componentIndex: 0 }).kind).toBe('notPlaced')
  })
  it('says whether the photo is masked, for the hint', () => {
    expect(unregisteredReasonKind({ kpCount: 12, masked: true })).toEqual({ kind: 'fewFeatures', n: 12, masked: 'yes' })
    expect(unregisteredReasonKind({ kpCount: 900, degree: 0 })).toEqual({ kind: 'noPairs', masked: 'no' })
  })
  it('tolerates missing facts', () => {
    expect(unregisteredReason({})).toBeNull()
    expect(unregisteredReason()).toBeNull()
  })
  // The Quality Report words the kind itself (quality.sparse.reason.*); in English it
  // says what the digest says, and has a hint for every kind but disabled.
  it('as a kind, reads in English as the label does', () => {
    for (const facts of [
      { disabled: true },
      { kpCount: 0 },
      { kpCount: 40 },
      { kpCount: 500, degree: 0 },
      { kpCount: 500, degree: 4, otherModel: 'Secondary sparse 1' },
      { kpCount: 500, degree: 4, componentIndex: 2 },
      { kpCount: 500, degree: 1, componentIndex: 0 },
    ]) {
      const r = unregisteredReasonKind(facts)
      expect(render(msg(`quality.sparse.reason.${r.kind}`, { n: r.n, name: r.name }), 'en')).toBe(
        unregisteredReason(facts),
      )
      if (r.kind !== 'disabled') {
        const hint = render(msg(`quality.sparse.hint.${r.kind}`, { masked: r.masked ?? 'no' }), 'en')
        expect(hint.length).toBeGreaterThan(20)
        expect(hint).not.toContain('quality.sparse')
      }
    }
  })
  it('a masked photo gets the hint about its mask', () => {
    const hint = (masked) => render(msg('quality.sparse.hint.fewFeatures', { masked }), 'en')
    expect(hint('yes')).toMatch(/masked/)
    expect(hint('no')).not.toMatch(/masked/)
  })
})

describe('leftOutPhotos', () => {
  const images = [
    { uuid: 'a', id: 1, name: 'a.jpg', kpCount: 5000 },
    { uuid: 'b', id: 2, name: 'b.jpg', kpCount: 5000, mask: { blob: {} } },
    { uuid: 'c', id: 3, name: 'c.jpg', kpCount: 5000, enabled: false },
    { uuid: 'd', id: 4, name: 'd.jpg', kpCount: 5000 },
  ]
  const graph = {
    degrees: new Map([
      ['a', 3],
      ['b', 0],
      ['c', 2],
      ['d', 2],
    ]),
    componentIndex: new Map([
      ['a', 0],
      ['c', 0],
      ['d', 1],
    ]),
  }
  it('lists the photos not in the model, with their facts', () => {
    const out = leftOutPhotos(images, {
      inModel: new Set(['a']),
      graph,
      otherModel: secondaryModelOf([
        { kind: 'sparse', secondary: true, name: 'Secondary sparse 1', cameras: new Map([['d', {}]]) },
        { kind: 'sparse', name: 'Main', cameras: new Map([['a', {}]]) },
      ]),
    })
    expect(out.map((p) => [p.name, unregisteredReasonKind(p.facts).kind])).toEqual([
      ['b.jpg', 'noPairs'],
      ['c.jpg', 'disabled'],
      ['d.jpg', 'otherModel'],
    ])
    expect(out[0].facts.masked).toBe(true)
    expect(out[2].facts.otherModel).toBe('Secondary sparse 1')
  })
  it('before matching every photo has no pairs', () => {
    const [p] = leftOutPhotos([images[0]], { inModel: new Set() })
    expect(unregisteredReasonKind(p.facts).kind).toBe('noPairs')
  })
})

describe('leftOutSummary', () => {
  it('counts the reasons, most common first, in one English line', () => {
    const line = leftOutSummary(
      [
        { kpCount: 900, degree: 0 },
        { kpCount: 0 },
        { kpCount: 900, degree: 0 },
        { kpCount: 900, degree: 2, componentIndex: 0 },
      ],
      80,
    )
    expect(line).toBe(
      '4 of 80 photos are not in the sparse model: 2 no accepted pairs, 1 no features, 1 matched, but not placed. ' +
        'Evaluate ▸ Quality Report ▸ Sparse lists each photo and what to try.',
    )
    expect(leftOutSummary([{ kpCount: 0 }], 2)).toMatch(/^1 of 2 photos is not/)
    expect(leftOutSummary([], 80)).toBeNull()
  })
  it('counts the photos no fact explains', () => {
    expect(unregisteredReasonCounts([{}, { kpCount: 0 }, {}])).toEqual([
      { kind: 'unknown', count: 2 },
      { kind: 'noFeatures', count: 1 },
    ])
  })
})

describe('imageResidualVectors', () => {
  it('returns obs pixel + (obs − projection) vector', () => {
    const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
    const cam = {
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
      K,
    }
    // Point at (0,0,10) projects to (500,400); observed at (503,404) → vector (3,4).
    const pts = SparsePoints.fromRecords([{ x: 0, y: 0, z: 10, viewsPx: new Map([['a', [503, 404]]]) }])
    const v = imageResidualVectors(cam, pts, 'a')
    expect(v).toHaveLength(1)
    expect(v[0].px).toBe(503)
    expect(v[0].du).toBeCloseTo(3, 6)
    expect(v[0].dv).toBeCloseTo(4, 6)
    expect(v[0].mag).toBeCloseTo(5, 6)
  })
  it('maps both endpoints through toScan and keeps mag in the pinhole frame', () => {
    const K = { fx: 1000, fy: 1000, cx: 500, cy: 400 }
    const cam = {
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
      K,
    }
    const pts = SparsePoints.fromRecords([{ x: 0, y: 0, z: 10, viewsPx: new Map([['a', [503, 404]]]) }])
    // A scale+offset stand-in for the scan→canonical affine: it stretches the vector,
    // which is exactly why the tail can't be mapped alone.
    const toScan = (x, y) => ({ x: 2 * x + 10, y: 3 * y - 5 })

    const v = imageResidualVectors(cam, pts, 'a', toScan)
    expect(v[0].px).toBeCloseTo(2 * 503 + 10, 6) // drawn at the mapped observation
    expect(v[0].py).toBeCloseTo(3 * 404 - 5, 6)
    expect(v[0].du).toBeCloseTo(6, 6) // 3 px × 2
    expect(v[0].dv).toBeCloseTo(12, 6) // 4 px × 3
    expect(v[0].mag).toBeCloseTo(5, 6) // unchanged — still the reported error
  })

  it('skips points not seen in the image; empty when no cam', () => {
    const cam = {
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
      K: { fx: 1, fy: 1, cx: 0, cy: 0 },
    }
    expect(
      imageResidualVectors(
        cam,
        SparsePoints.fromRecords([{ x: 0, y: 0, z: 1, viewsPx: new Map([['b', [0, 0]]]) }]),
        'a',
      ),
    ).toEqual([])
    expect(imageResidualVectors(null, SparsePoints.empty(), 'a')).toEqual([])
  })
})
