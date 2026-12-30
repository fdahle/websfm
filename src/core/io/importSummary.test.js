// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import { importSummary, trackInBox, summaryText, SESSION_GAP_MS } from './importSummary.js'
import { render } from '../i18n/index.js'

const at = (iso) => new Date(iso)
const photo = (over = {}) => ({ meta: { make: 'DJI', model: 'FC6310', ...over }, bytes: 1_000_000 })

describe('importSummary', () => {
  it('counts photos, bytes and cameras, the most used first', () => {
    const s = importSummary([photo(), photo(), photo({ make: 'Sony', model: 'A7R' }), { meta: {}, bytes: 5 }])
    expect(s.photos).toBe(4)
    expect(s.bytes).toBe(3_000_005)
    expect(s.cameras).toEqual([
      { name: 'DJI FC6310', n: 2 },
      { name: 'Sony A7R', n: 1 },
    ])
  })
  it('finds the time span and splits sessions at long pauses', () => {
    const s = importSummary([
      photo({ dateTime: at('2025-05-14T10:40:00Z') }),
      photo({ dateTime: at('2025-05-14T09:12:00Z') }),
      photo({ dateTime: at('2025-05-14T09:30:00Z') }),
      photo({ dateTime: '2025-05-14T09:50:00Z' }), // a 20 min pause: same session
      photo({}), // no time: neither span nor session
    ])
    expect(new Date(s.from).toISOString()).toBe('2025-05-14T09:12:00.000Z')
    expect(new Date(s.to).toISOString()).toBe('2025-05-14T10:40:00.000Z')
    expect(s.sessions).toBe(2) // 09:50 → 10:40 is 50 min
  })
  it('makes one session of a pause exactly the gap long, and none without times', () => {
    const t0 = Date.parse('2025-01-01T00:00:00Z')
    const s = importSummary([photo({ dateTime: new Date(t0) }), photo({ dateTime: new Date(t0 + SESSION_GAP_MS) })])
    expect(s.sessions).toBe(1)
    expect(importSummary([photo()]).sessions).toBe(0)
  })
  it('keeps the GPS track in capture order and drops missing or 0,0 fixes', () => {
    const s = importSummary([
      photo({ dateTime: at('2025-05-14T09:02:00Z'), gpsLon: 4.37, gpsLat: 52.01 }),
      photo({ dateTime: at('2025-05-14T09:01:00Z'), gpsLon: 4.36, gpsLat: 52.0 }),
      photo({ dateTime: at('2025-05-14T09:03:00Z'), gpsLon: 0, gpsLat: 0 }),
      photo({ dateTime: at('2025-05-14T09:04:00Z'), gpsLon: null, gpsLat: null }),
    ])
    expect(s.track).toEqual([
      [4.36, 52.0],
      [4.37, 52.01],
    ])
  })
})

describe('trackInBox', () => {
  it('keeps a square on the ground square, at the latitude it is at', () => {
    // 0.01° of latitude and 0.01°/cos(60°) of longitude are the same distance.
    const lat = 60
    const d = 0.01
    const k = Math.cos((lat * Math.PI) / 180)
    const pts = trackInBox(
      [
        [0, lat],
        [d / k, lat],
        [d / k, lat + d],
        [0, lat + d],
      ],
      200,
      100,
      10,
    )
    const w = pts[1][0] - pts[0][0]
    const h = pts[0][1] - pts[3][1] // north is up: y grows southwards
    // Within 0.1 px: the scale is taken at the mean latitude, 60.005°, not at 60°.
    expect(Math.abs(w - h)).toBeLessThan(0.1)
    expect(h).toBeCloseTo(80, 2) // fits the box's height less its padding
    // Centred across the width.
    expect((pts[0][0] + pts[1][0]) / 2).toBeCloseTo(100, 6)
  })
  it('puts a single place in the middle', () => {
    expect(trackInBox([[5, 50]], 120, 80)).toEqual([[60, 40]])
    expect(
      trackInBox(
        [
          [5, 50],
          [5, 50],
        ],
        120,
        80,
      ),
    ).toEqual([
      [60, 40],
      [60, 40],
    ])
    expect(trackInBox([], 120, 80)).toEqual([])
  })

  it('draws a track over the 180° meridian as the same track elsewhere', () => {
    const shape = [-0.02, -0.01, 0, 0.01, 0.02]
    const box = (lon0) =>
      trackInBox(
        shape.map((d, i) => [((lon0 + d + 540) % 360) - 180, 10 + (i % 2) * 0.01]),
        120,
        80,
      )
    const there = box(20)
    box(180).forEach((p, i) => {
      expect(p[0]).toBeCloseTo(there[i][0], 4)
      expect(p[1]).toBeCloseTo(there[i][1], 4)
    })
  })
})

describe('summaryText', () => {
  const show = (s) => {
    const { title, lines } = summaryText(s)
    return [render(title), ...lines.map((l) => (Array.isArray(l) ? l.map((m) => render(m)).join(' · ') : render(l)))]
  }
  const base = { photos: 212, cameras: [], from: null, to: null, sessions: 0, bytes: 0, track: [] }
  it('says what the batch holds', () => {
    const t0 = new Date(2025, 4, 14, 9, 12).getTime()
    const t1 = new Date(2025, 4, 14, 10, 40).getTime()
    const s = {
      ...base,
      cameras: [
        { name: 'DJI FC6310', n: 200 },
        { name: 'Sony A7R', n: 12 },
      ],
      from: t0,
      to: t1,
      sessions: 3,
      bytes: 2.1 * 1024 ** 3,
      track: [
        [4, 52],
        [4.1, 52],
      ],
    }
    expect(show(s)).toEqual([
      '212 photos imported',
      'DJI FC6310 and 1 more camera',
      'May 14, 2025, 9:12 AM–10:40 AM · 3 sessions',
      '2.1 GB',
      '2 GPS positions',
    ])
  })
  it('spans days, leaves one session unsaid, and says what is missing', () => {
    const s = { ...base, from: new Date(2025, 4, 12, 9).getTime(), to: new Date(2025, 4, 14, 9).getTime(), sessions: 1 }
    expect(show({ ...s, bytes: 50 * 1024 ** 2 })).toEqual([
      '212 photos imported',
      'No camera named in the photos',
      'May 12, 2025 – May 14, 2025',
      '50.0 MB',
      'No GPS positions in the photos',
    ])
  })
})
