// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { chi2Cdf, chi2Critical, controlVerdicts, groupScale, precisionSummary, runControlCheck } from './controlTest.js'

// A precision section as parsePrecision returns it, with the given control items.
function section({ priors = [], anchors = [], nCam = 3, cams = null, points = null, sigma0Sq = 1 } = {}) {
  const cameras = cams ?? new Float64Array(nCam * 12)
  const groups = Object.fromEntries(
    ['ties', 'marks', 'gcps', 'dem', 'positions', 'orientations'].map((k) => [k, { vpv: 0, r: 0, n: 0 }]),
  )
  groups.ties = { vpv: 100 * sigma0Sq, r: 100, n: 400 }
  return {
    status: 'ok',
    sigma0Sq,
    redundancy: 100,
    groups,
    cameras,
    points: points ?? new Float64Array(0),
    anchors,
    priors,
  }
}
const item = (index, T, dof = 3, d = [0, 0, 0]) => ({ index, T, dof, r: 1, d })
const I = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

describe('chi2Critical', () => {
  it('gives the tabulated χ² values at α = 0.001 and the medians', () => {
    // Tables: χ²(1) 10.828, χ²(2) 13.816, χ²(3) 16.266; medians 0.455, 1.386, 2.366.
    expect(chi2Critical(1, 0.001)).toBeCloseTo(10.828, 2)
    expect(chi2Critical(2, 0.001)).toBeCloseTo(13.816, 2)
    expect(chi2Critical(3, 0.001)).toBeCloseTo(16.266, 2)
    expect(chi2Critical(1, 0.5)).toBeCloseTo(0.455, 2)
    expect(chi2Critical(3, 0.5)).toBeCloseTo(2.366, 2)
  })

  it('is the inverse of the distribution', () => {
    for (const dof of [1, 2, 3])
      for (const a of [0.05, 0.01]) expect(1 - chi2Cdf(chi2Critical(dof, a), dof)).toBeCloseTo(a, 5)
  })
})

describe('groupScale', () => {
  it('is 1 for items that follow χ², and their excess when they are all too large', () => {
    const med3 = chi2Critical(3, 0.5)
    const right = Array.from({ length: 9 }, (_, i) => ({ T: med3 * (0.5 + i / 8), dof: 3 }))
    expect(groupScale(right, 5)).toBe(1)
    const fourTimes = right.map((q) => ({ ...q, T: 4 * q.T }))
    expect(groupScale(fourTimes, 5)).toBeCloseTo(4, 6)
    // Too few to tell a bad σ from a bad item.
    expect(groupScale(fourTimes.slice(0, 4), 5)).toBe(1)
  })
})

describe('controlVerdicts', () => {
  const uuids = Array.from({ length: 20 }, (_, i) => `c${i}`)
  const typical = (i) => item(i, 1 + (i % 5) * 0.6)

  it('fails the one position far past the others and leaves it out', () => {
    const priors = uuids.map((_, i) => (i === 7 ? item(7, 400) : typical(i)))
    const v = controlVerdicts({ precision: section({ priors }), uuids })
    expect(v.positions.checked).toBe(20)
    expect(v.positions.failing.map((q) => q.uuid)).toEqual(['c7'])
    expect(v.positions.excluded.map((q) => q.uuid)).toEqual(['c7'])
    expect(v.positions.systematic).toBe(false)
  })

  it('scales an optimistic declared precision away, but still finds the wrong one', () => {
    // Every statistic 10 × what χ² gives (σ declared √10 too small) and one 30 × more.
    const priors = uuids.map((_, i) => (i === 3 ? item(3, 3000) : { ...typical(i), T: 10 * typical(i).T }))
    const v = controlVerdicts({ precision: section({ priors }), uuids })
    expect(v.positions.scale).toBeGreaterThan(5)
    expect(v.positions.failing.map((q) => q.uuid)).toEqual(['c3'])
  })

  it('leaves none out when too many fail: a shared error', () => {
    const priors = uuids.map((_, i) => (i < 5 ? item(i, 500) : typical(i)))
    const v = controlVerdicts({ precision: section({ priors }), uuids }, { maxExcludedShare: 0.1 })
    expect(v.positions.failing).toHaveLength(5)
    expect(v.positions.systematic).toBe(true)
    expect(v.positions.excluded).toEqual([])
  })

  it('tests a GCP by its own degrees of freedom and skips the DEM anchors', () => {
    // Two DEM anchors first (never judged), then GCPs: "A" fails in its 1 checked
    // direction, "B" passes, "C" is unchecked.
    const anchors = [item(0, 900, 1), item(1, 900, 1), item(2, 12, 1), item(3, 9, 3), item(4, NaN, 0)]
    const v = controlVerdicts({
      precision: section({ anchors }),
      uuids,
      demCount: 2,
      anchorNames: [null, null, 'A', 'B', 'C'],
    })
    expect(v.gcps.checked).toBe(2)
    expect(v.gcps.failing.map((q) => q.name)).toEqual(['A'])
  })

  it('has no verdicts for a solve without precision', () => {
    const v = controlVerdicts({ precision: { ...section(), status: 'too-large' }, uuids })
    expect(v.positions.failing).toEqual([])
    expect(v.gcps.checked).toBe(0)
  })
})

describe('precisionSummary', () => {
  it('turns solver covariances into survey-frame σ in metres, scaled by σ0²', () => {
    // The survey frame: x_survey = 2 · R · x_solver, R a quarter turn about up (z), in
    // feet (0.3048 m). Camera 0's centre variance 1e-4 along solver x and 4e-4 along y:
    // in the survey frame solver x is N, y is −E; σ0² = 2.25 (σ0 1.5).
    const R = [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ]
    const cams = new Float64Array(12)
    cams.set([1e-4, 0, 0, 4e-4, 0, 9e-4, 1e-6, 0, 0, 1e-6, 0, 4e-6])
    // One tie point: trace 5e-4 with 1e-4 of it along up.
    const points = Float64Array.of(5e-4, 1e-4)
    const rec = {
      stage: 'positions',
      precision: section({ cams, nCam: 1, points, sigma0Sq: 2.25, priors: [item(0, 2, 3, [0.1, 0, 0])] }),
      uuids: ['a'],
      fit: { scale: 2, R },
      nTies: 1,
    }
    const s = precisionSummary(rec, controlVerdicts(rec), { metresPerUnit: 0.3048 })
    const k = 1.5 * 2 * 0.3048
    expect(s.sigma0).toBeCloseTo(1.5, 12)
    expect(s.cameras[0].e).toBeCloseTo(k * 0.02, 12)
    expect(s.cameras[0].n).toBeCloseTo(k * 0.01, 12)
    expect(s.cameras[0].u).toBeCloseTo(k * 0.03, 12)
    // Orientations are about the camera's axes: unchanged by the frame, in degrees.
    expect(s.cameras[0].z).toBeCloseTo(1.5 * 0.002 * (180 / Math.PI), 10)
    expect(s.ties.v.median).toBeCloseTo(k * 0.01, 12)
    expect(s.ties.h.median).toBeCloseTo(k * 0.02, 12)
    // The offset: solver x is survey N.
    expect(s.positions[0].d[0]).toBeCloseTo(0, 12)
    expect(s.positions[0].d[1]).toBeCloseTo(2 * 0.1 * 0.3048, 12)
    expect(s.positions[0].verdict).toBe('pass')
    expect(s.groups.ties.sigma0).toBeCloseTo(1.5, 12)
    expect(s.groups.gcps).toBeUndefined()
  })

  it('leaves the GCP points out of the tie point σ', () => {
    const points = Float64Array.of(5e-4, 1e-4, 1, 0.5)
    const rec = { stage: 'gcps', precision: section({ nCam: 0, points }), uuids: [], fit: { scale: 1, R: I }, nTies: 1 }
    expect(precisionSummary(rec, null).ties.n).toBe(1)
  })
})

describe('a model too large to invert', () => {
  // bundle/precision.rs PRECISION_APPROX: σ0 and the tests, no camera or point σ, no
  // redundancies.
  const uuids = Array.from({ length: 12 }, (_, i) => `c${i}`)
  const approx = () => {
    const p = section({ nCam: 0, priors: uuids.map((_, i) => item(i, i === 4 ? 300 : 1 + (i % 4) * 0.5)) })
    for (const g of Object.values(p.groups)) g.r = NaN
    return { ...p, status: 'approximate', priors: p.priors.map((q) => ({ ...q, r: NaN })) }
  }

  it('still judges the control, and gives σ0 but no camera or tie point σ', () => {
    const rec = { stage: 'positions', precision: approx(), uuids, fit: { scale: 1, R: I }, nTies: 0 }
    const v = controlVerdicts(rec)
    expect(v.positions.excluded.map((q) => q.uuid)).toEqual(['c4'])
    const s = precisionSummary(rec, v)
    expect(s.status).toBe('approximate')
    expect(s.sigma0).toBeCloseTo(1, 12)
    expect(s.cameras).toEqual([])
    expect(s.cameraStats).toBeNull()
    expect(s.ties.n).toBe(0)
    expect(s.groups.ties.sigma0).toBeNull()
    expect(s.positions.find((q) => q.uuid === 'c4').verdict).toBe('fail')
    expect(s.positions[0].r).toBeNull()
  })

  it('leaves the failing position out and says the check was approximate', async () => {
    let rec = { stage: 'dem', precision: approx(), uuids, fit: { scale: 1, R: I }, nTies: 0 }
    const lines = []
    const left = []
    await runControlCheck({
      session: { lastPrecision: () => rec, excludePositions: (u) => left.push(...u) },
      rerun: async () => {
        const p = approx()
        p.priors[4].T = 1
        rec = { ...rec, precision: p }
      },
      cfg: {},
      log: (line, level) => lines.push([level, line]),
      nameOfCam: (u) => u,
    })
    expect(left).toEqual(['c4'])
    expect(lines.some(([l, t]) => l === 'info' && t.includes('too large to invert'))).toBe(true)
  })
})

describe('runControlCheck', () => {
  const uuids = Array.from({ length: 12 }, (_, i) => `c${i}`)
  const record = (bad) => ({
    stage: 'gcps',
    precision: section({
      nCam: 12,
      priors: uuids.map((_, i) => (bad.has(i) ? item(i, 300, 3, [0.5, 0, 0]) : item(i, 1 + (i % 4) * 0.5))),
    }),
    uuids,
    fit: { scale: 1, R: I },
    nTies: 0,
  })

  it('leaves out the failing position, solves that stage again and records it', async () => {
    let rec = record(new Set([4]))
    const excluded = []
    const reruns = []
    const lines = []
    const summary = await runControlCheck({
      session: { lastPrecision: () => rec, excludePositions: (u) => excluded.push(...u) },
      rerun: async (stage) => {
        reruns.push(stage)
        rec = record(new Set())
      },
      cfg: {},
      log: (line, level) => lines.push([level, line]),
      nameOfCam: (u) => `IMG_${u}`,
    })
    expect(excluded).toEqual(['c4'])
    expect(reruns).toEqual(['gcps'])
    expect(lines.filter(([l]) => l === 'warn')).toHaveLength(1)
    expect(lines[0][1]).toContain('IMG_c4')
    expect(summary.positions.filter((q) => q.verdict === 'excluded').map((q) => q.uuid)).toEqual(['c4'])
    expect(summary.positions.filter((q) => q.verdict === 'fail')).toEqual([])
  })

  it('only reports with zero rounds', async () => {
    const rec = record(new Set([4]))
    const lines = []
    const summary = await runControlCheck({
      session: { lastPrecision: () => rec, excludePositions: () => expect.fail('left out') },
      rerun: async () => expect.fail('solved again'),
      cfg: { controlCheckRounds: 0 },
      log: (line, level) => lines.push([level, line]),
      nameOfCam: (u) => u,
    })
    expect(summary.positions.find((q) => q.uuid === 'c4').verdict).toBe('fail')
    expect(lines.some(([l, t]) => l === 'warn' && t.includes('kept'))).toBe(true)
  })
})
