// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { classify, thresholdHint, thresholdHintMsg, projectHealth, EVAL_THRESHOLDS } from './health.js'
import { render } from '../i18n/index.js'

describe('classify', () => {
  it('null value → missing', () => {
    expect(classify(null, EVAL_THRESHOLDS.reprojMedianPx)).toBe('missing')
  })
  it('low-dir: bigger is worse', () => {
    const thr = { warn: 1, bad: 2, dir: 'low' }
    expect(classify(0.5, thr)).toBe('ok')
    expect(classify(1.0, thr)).toBe('warn')
    expect(classify(2.5, thr)).toBe('bad')
  })
  it('high-dir: smaller is worse', () => {
    const thr = { warn: 90, bad: 70, dir: 'high' }
    expect(classify(95, thr)).toBe('ok')
    expect(classify(80, thr)).toBe('warn')
    expect(classify(50, thr)).toBe('bad')
  })
  it('low-abs uses magnitude', () => {
    const thr = { warn: 5, bad: 15, dir: 'low-abs' }
    expect(classify(-3, thr)).toBe('ok')
    expect(classify(-8, thr)).toBe('warn')
    expect(classify(20, thr)).toBe('bad')
  })
})

describe('thresholdHint', () => {
  it('phrases by direction', () => {
    expect(thresholdHint({ warn: 1, dir: 'low' }, 'px')).toBe('warn > 1 px')
    expect(thresholdHint({ warn: 90, dir: 'high' }, '%')).toBe('warn < 90 %')
    expect(thresholdHint({ warn: 5, dir: 'low-abs' }, '%')).toBe('warn > ±5 %')
  })
  // The Quality Report's translated caption says in English what the digest says.
  it('as a message, reads in English as the caption does', () => {
    for (const thr of [
      { warn: 1.5, dir: 'low' },
      { warn: 90, dir: 'high' },
      { warn: 5, dir: 'low-abs' },
    ])
      expect(render(thresholdHintMsg(thr, 'px'), 'en')).toBe(thresholdHint(thr, 'px'))
    expect(thresholdHintMsg(null)).toBeNull()
  })
})

describe('projectHealth', () => {
  it('marks missing prerequisites without dropping the row', () => {
    const rows = projectHealth({})
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    // Every canonical row is present even on an empty snapshot.
    for (const id of ['registered', 'reproj', 'tracks', 'graph', 'selfcal', 'focal', 'gcp', 'pose', 'dem', 'depth'])
      expect(byId[id]).toBeTruthy()
    expect(byId.reproj.status).toBe('missing')
    expect(byId.gcp.status).toBe('missing')
    expect(render(byId.gcp.hint)).toMatch(/GCP/i)
  })

  it('computes registered %, reproj, ≥3-view %, graph and colours them', () => {
    const rows = projectHealth({
      imageCount: 10,
      registeredCount: 10,
      reproj: { median: 0.6, p95: 2, max: 5, n: 100 },
      histogram: [
        { views: 2, count: 40, pct: 40 },
        { views: 3, count: 30, pct: 30 },
        { views: 4, count: 30, pct: 30 },
        { views: '8+', count: 0, pct: 0 },
      ],
      graph: { components: [['a', 'b', 'c']], isolated: [] },
    })
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    expect(byId.registered.value).toBe(100)
    expect(byId.registered.status).toBe('ok')
    expect(byId.reproj.status).toBe('ok')
    expect(byId.tracks.value).toBeCloseTo(60, 5) // 60 of 100 in ≥3-view bins
    expect(byId.graph.value).toBe(1)
    expect(byId.graph.status).toBe('ok')
  })

  it('treats sub-quarter-pixel composed warp error as healthy', () => {
    const row = projectHealth({ selfCal: [{ sensorId: 's1', fitRmsPx: 0.2 }] }).find((r) => r.id === 'selfcal')
    expect(render(row.label)).toBe('Lens correction fit, RMS')
    expect(row.status).toBe('ok')
  })

  it('flags a split graph and a low registration rate', () => {
    const rows = projectHealth({
      imageCount: 10,
      registeredCount: 6,
      graph: { components: [['a', 'b'], ['c']], isolated: ['d'] },
    })
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    expect(byId.registered.status).toBe('bad') // 60% < 70
    expect(byId.graph.status).toBe('warn') // 2 components
    expect(render(byId.graph.hint)).toMatch(/isolated/)
  })

  it('computes GCP/pose/DEM RMSE from report rows', () => {
    const rows = projectHealth({
      gcpReport: [{ dTotal: 0.3 }, { dTotal: 0.4 }, { dTotal: null }],
      poseReport: [{ dTotal: 3 }, { dTotal: 4 }],
      demCheck: [{ dz: 0.5 }, { dz: -0.5 }],
      crsUnit: 'm',
    })
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    expect(byId.gcp.value).toBeCloseTo(Math.sqrt((0.09 + 0.16) / 2), 6)
    expect(byId.gcp.status).toBe('ok')
    expect(byId.pose.value).toBeCloseTo(Math.sqrt((9 + 16) / 2), 6)
    expect(byId.pose.status).toBe('warn') // 3.53 ≥ 2
    expect(byId.dem.value).toBeCloseTo(0.5, 6)
  })

  it('uses checkpoint RMSE instead of blending control fit residuals', () => {
    const row = projectHealth({
      gcpReport: [
        { role: 'control', dTotal: 0.01 },
        { role: 'check', dTotal: 2 },
        { role: 'check', dTotal: 4 },
      ],
    }).find((r) => r.id === 'gcp')
    expect(render(row.label)).toBe('Checkpoint RMSE')
    expect(render(row.label, 'de')).toBe('Checkpoint-RMSE')
    expect(row.value).toBeCloseTo(Math.sqrt(10), 6)
    expect(render(row.hint)).toBe('independent accuracy')
  })

  // Each row that has a next step names it; a row that is fine names none.
  describe('next steps', () => {
    const byId = (snap) => Object.fromEntries(projectHealth(snap).map((r) => [r.id, r]))

    it('flags the one GCP far off the rest and points at it', () => {
      const gcpReport = [0.02, 0.03, 0.025, 0.03, 0.2].map((d, i) => ({ dTotal: d, gcpId: `g${i}`, name: `P${i}` }))
      const r = byId({ gcpReport }).gcpOutlier
      expect(r.value).toBeCloseTo(0.2 / 0.0275, 6) // worst over the median of the other four
      expect(r.status).toBe('bad')
      expect(r.action).toEqual({ gcp: 'g4' })
      expect(render(r.hint)).toContain('"P4"')
      // Even residuals: no outlier, no action.
      const even = byId({ gcpReport: gcpReport.slice(0, 4) }).gcpOutlier
      expect(even.status).toBe('ok')
      expect(even.action).toBeUndefined()
      // Fewer than four GCPs: no robust "rest" to compare with.
      expect(byId({ gcpReport: gcpReport.slice(2) }).gcpOutlier).toBeUndefined()
    })

    it('measures ground seen by one or two photos, on aerial blocks only', () => {
      const r = byId({ overlapShares: { one: 0.1, two: 0.15, threePlus: 0.75 } }).overlap
      expect(r.value).toBeCloseTo(25, 6)
      expect(r.status).toBe('warn')
      expect(byId({ overlapShares: null }).overlap).toBeUndefined()
    })

    it('asks to georeference a model left in its own frame when it could be placed', () => {
      const base = { registeredCount: 10, georef: null }
      expect(byId({ ...base, hasPositions: true }).georef).toMatchObject({
        status: 'warn',
        action: { command: 'georeference' },
      })
      expect(byId({ ...base, hasGcps: true }).georef.status).toBe('warn')
      expect(byId(base).georef.status).toBe('missing') // nothing to place it with
      expect(byId(base).georef.action).toBeUndefined()
      const done = byId({ ...base, georef: 'EPSG:32632', hasGcps: true }).georef
      expect(done).toMatchObject({ status: 'ok', value: 'EPSG:32632' })
      expect(done.action).toBeUndefined()
      expect(byId({ registeredCount: 0, georef: null, hasGcps: true }).georef).toBeUndefined()
    })

    it('names the step that makes a missing measure', () => {
      const rows = byId({ imageCount: 10, registeredCount: 8, graph: { components: [[1, 2]] } })
      expect(rows.gcp.action).toEqual({ command: 'import-gcps' })
      expect(rows.depth.action).toEqual({ command: 'compute-depth' })
      // Nothing registered: no GCP or depth step offered yet.
      const none = byId({ imageCount: 10, registeredCount: 0 })
      expect(none.depth.action).toBeUndefined()
    })
  })
})
