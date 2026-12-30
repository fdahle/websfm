// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect } from 'vitest'
import { runStripRows, trackLengthChart, formatDuration, settingsText } from './reportExtras.js'
import { loadLanguage } from '../i18n/index.js'

describe('formatDuration', () => {
  it('reads as seconds, minutes or hours', () => {
    expect(formatDuration(12_345)).toBe('12.3 s')
    expect(formatDuration(245_000)).toBe('4 min 05 s')
    expect(formatDuration(3_720_000)).toBe('1 h 02 min')
    expect(formatDuration(null)).toBe('—')
    expect(formatDuration(NaN)).toBe('—')
  })
  it('takes the decimal sign of the report language', async () => {
    await loadLanguage('de')
    expect(formatDuration(12_345, 'de')).toBe('12,3 s')
  })
})

describe('in another language', () => {
  it('names the stages by their commands there, and keeps the settings as recorded', async () => {
    await loadLanguage('de')
    const rows = runStripRows(
      {
        detect: { detector: 'sift', mixed: true },
        detectRun: { wallMs: 1000, images: 1 },
        detected: 3,
        dem: { width: 10, height: 10, gsd: 0.05 },
      },
      'de',
    )
    expect(rows.map((r) => r.stage)).toEqual(['Features erkennen', 'DEM'])
    expect(rows[0].settings).toBe('detector=sift (Fotos mit unterschiedlichen Einstellungen erkannt)')
    expect(rows[0].time).toBe('1,0 s (letzter Lauf: 1 Foto)')
    expect(rows[1].settings).toBe('size=10×10 px · gsd=0,05')
    expect(trackLengthChart([{ views: 2, count: 5, pct: 100 }], 'de').caption).toBe(
      'Verknüpfungspunkte nach Fotos je Verknüpfungspunkt',
    )
  })
})

describe('settingsText', () => {
  it('lists plain values, leaves out nulls, nested records and skipped keys', () => {
    expect(settingsText({ a: 1.23456789, b: null, c: 'x', d: { e: 1 }, f: [1, 2], g: '' }, { skip: ['c'] })).toBe(
      'a=1.2346 · f=1,2',
    )
    expect(settingsText(null)).toBe('')
  })
})

describe('runStripRows', () => {
  it('has a row per stage with a record, in run order, with the recorded times', () => {
    const rows = runStripRows({
      detect: { maxDim: 2400, maxKeypoints: 10000, mixed: true, kpCapHitPct: 50 },
      matchRun: { strategy: 'exhaustive', matcher: 'bruteforce', nPairs: 45, timings: { wallMs: 7500 } },
      summary: { config: { reprjThreshold: 4 }, timings: { totalMs: 61_000 } },
      depthSummary: { settings: { maxDim: 1500 }, backend: 'gpu', totalMs: 90_000 },
      denseSummary: { mergeCell: 0.02 },
      dem: { width: 100, height: 50, gsd: 0.05123, crs: 'EPSG:32633', buildMs: 4_200 },
      ortho: null,
      unit: 'm',
    })
    expect(rows.map((r) => r.stage)).toEqual([
      'Detect Features',
      'Match Features',
      'Sparse Model',
      'Depth Maps',
      'Dense Cloud',
      'DEM',
    ])
    expect(rows[0].settings).toBe('maxDim=2400 · maxKeypoints=10000 (photos detected with different settings)')
    expect(rows[1]).toMatchObject({ settings: 'strategy=exhaustive · matcher=bruteforce · pairs=45', time: '7.5 s' })
    expect(rows[2].time).toBe('1 min 01 s')
    expect(rows[3].settings).toBe('maxDim=1500 · backend=gpu')
    expect(rows[4].time).toBe('—')
    expect(rows[5].settings).toBe('size=100×50 px · gsd=0.0512 m · crs=EPSG:32633')
    expect(rows[5].time).toBe('4.2 s')
    expect(rows[0].time).toBe('—')
    expect(runStripRows({})).toEqual([])
  })

  it("gives Detect the last run's wall time, and says when that run covered fewer photos", () => {
    const detect = { maxDim: 2400 }
    const at = (detectRun, detected) => runStripRows({ detect, detectRun, detected })[0].time
    expect(at({ wallMs: 95_000, images: 212 }, 212)).toBe('1 min 35 s')
    expect(at({ wallMs: 8_000, images: 12 }, 212)).toBe('8.0 s (last run: 12 photos)')
    expect(at(null, 212)).toBe('—')
    expect(runStripRows({ ortho: { width: 10, height: 10, buildMs: 61_000 } })[0]).toMatchObject({
      stage: 'Orthophoto',
      time: '1 min 01 s',
    })
  })
})

describe('trackLengthChart', () => {
  it('turns the histogram into bars, and nothing without tie points', () => {
    const c = trackLengthChart([
      { views: 2, count: 30, pct: 60 },
      { views: '8+', count: 20, pct: 40 },
    ])
    expect(c.bars).toEqual([
      { label: '2', value: 30, pct: 60 },
      { label: '8+', value: 20, pct: 40 },
    ])
    expect(trackLengthChart([{ views: 2, count: 0, pct: 0 }])).toBeNull()
    expect(trackLengthChart(null)).toBeNull()
  })
})
