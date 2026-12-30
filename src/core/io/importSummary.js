// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../i18n/msg.js'
import { joinLongitudes } from '../longitude.js'

// What a batch of imported photos holds, for the card the app shows when an import
// ends: how many, from which cameras, when they were taken (and in how many
// sessions), how much data, and where (the GPS fixes, in capture order, for a small
// map). Pure: plain image records in, plain data out.

// A pause this long between two photos starts a new session (another flight, another
// visit). Shorter pauses are a battery swap or a walk to the next side.
export const SESSION_GAP_MS = 30 * 60 * 1000

function timeOf(meta) {
  const d = meta?.dateTime
  if (!d) return null
  const t = d instanceof Date ? d.getTime() : Date.parse(d)
  return Number.isFinite(t) ? t : null
}

// `images`: [{ meta, bytes }]. → { photos, cameras: [{ name, n }] (most first),
// from, to (ms or null), sessions, bytes, track: [[lon, lat]] in capture order }.
export function importSummary(images, { sessionGapMs = SESSION_GAP_MS } = {}) {
  const cameras = new Map()
  const timed = []
  let bytes = 0
  for (const img of images) {
    const m = img.meta ?? {}
    const name = [m.make, m.model].filter(Boolean).join(' ').trim()
    if (name) cameras.set(name, (cameras.get(name) ?? 0) + 1)
    bytes += Number(img.bytes) || 0
    timed.push({ t: timeOf(m), lon: m.gpsLon, lat: m.gpsLat })
  }
  // Photos without a time keep their import order, after the timed ones.
  timed.sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity))
  const times = timed.map((p) => p.t).filter((t) => t != null)
  let sessions = times.length ? 1 : 0
  for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > sessionGapMs) sessions++
  const track = timed
    .filter((p) => Number.isFinite(p.lon) && Number.isFinite(p.lat) && !(p.lon === 0 && p.lat === 0))
    .map((p) => [p.lon, p.lat])
  return {
    photos: images.length,
    cameras: [...cameras].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    from: times.length ? times[0] : null,
    to: times.length ? times[times.length - 1] : null,
    sessions,
    bytes,
    track,
  }
}

// The track laid into a w × h box (y down), `pad` from its edges, with the same scale
// both ways: an equirectangular view whose longitudes are shrunk by the cosine of the
// mean latitude, so a square block stays square. A single place (or many photos from
// one spot) sits in the middle. → [[x, y]] in the track's order.
export function trackInBox(track, w, h, pad = 8) {
  if (!track.length) return []
  const meanLat = track.reduce((s, p) => s + p[1], 0) / track.length
  const k = Math.cos((meanLat * Math.PI) / 180)
  const lons = joinLongitudes(track.map((p) => p[0])) // a track over the 180° meridian stays in one piece
  const pts = track.map(([, lat], i) => [lons[i] * k, -lat])
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const [x, y] of pts) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const spanX = x1 - x0,
    spanY = y1 - y0
  const span = Math.max(spanX / (w - 2 * pad), spanY / (h - 2 * pad))
  if (!(span > 0)) return pts.map(() => [w / 2, h / 2])
  const ox = (w - spanX / span) / 2,
    oy = (h - spanY / span) / 2
  return pts.map(([x, y]) => [ox + (x - x0) / span, oy + (y - y0) / span])
}

// The card's text as messages (core/i18n): the title, then a line each for the
// cameras, the time span (with the sessions when there were several), the size and
// the GPS positions. A line with nothing to say is left out, bar the camera.
export function summaryText(s) {
  const lines = []
  lines.push(
    s.cameras.length
      ? msg('importSummary.cameras', { name: s.cameras[0].name, more: s.cameras.length - 1 })
      : msg('importSummary.noCamera'),
  )
  if (s.from != null) {
    const sameDay = new Date(s.from).toDateString() === new Date(s.to).toDateString()
    const span = msg(sameDay ? 'importSummary.sameDay' : 'importSummary.days', { from: s.from, to: s.to })
    lines.push(s.sessions > 1 ? [span, msg('importSummary.sessions', { n: s.sessions })] : [span])
  }
  if (s.bytes > 0) {
    const gb = s.bytes / 1024 ** 3
    lines.push(gb >= 1 ? msg('importSummary.gb', { n: gb }) : msg('importSummary.mb', { n: s.bytes / 1024 ** 2 }))
  }
  lines.push(s.track.length ? msg('importSummary.gps', { n: s.track.length }) : msg('importSummary.noGps'))
  return { title: msg('importSummary.title', { n: s.photos }), lines }
}
