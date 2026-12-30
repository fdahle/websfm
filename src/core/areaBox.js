// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A search area the user gives by hand (Find GCPs ▸ Sentinel-2 ▸ Mark on a map): a
// lon/lat box from typed coordinates, a place found by name, or a box drawn on the
// map, and the polygon it becomes. Pure.

import { METRES_PER_DEGREE } from './constants.js'

// One coordinate: decimal degrees, or degrees, minutes and seconds, with an optional
// hemisphere letter (N S E W, or O for east as in German).
const COORD =
  /([+-]?\d+(?:\.\d+)?)\s*(?:°\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*(?:(\d+(?:\.\d+)?)\s*(?:["″”]|'')\s*)?)?)?\s*([NSEWO](?![a-z]))?/gi

/**
 * A typed position as [lon, lat], or null when it does not read as one: "52.0116,
 * 4.3571" (latitude first, as map sites copy it), "52.0116 4.3571", "52.0116° N,
 * 4.3571° E", "52°0'41.8"N 4°21'25.6"E", "4.3571 E 52.0116 N", or with decimal
 * commas ("52,0116; 4,3571"). Without hemisphere letters the first is the latitude.
 */
export function parseLatLon(text) {
  let s = String(text ?? '').trim()
  // Decimal commas: two numbers that each have one, and no point anywhere.
  if (!s.includes('.') && /^[+-]?\d+,\d+\D*?[\s;]+\D*?[+-]?\d+,\d+\D*$/.test(s)) s = s.replace(/(\d),(\d)/g, '$1.$2')
  const found = [...s.matchAll(COORD)]
  if (found.length !== 2) return null
  // Nothing else but separators between and around them.
  if (s.replace(COORD, '').replace(/[\s,;]/g, '') !== '') return null
  const read = (m) => {
    const deg = Number(m[1]),
      min = m[2] ? Number(m[2]) : 0,
      sec = m[3] ? Number(m[3]) : 0
    if (min >= 60 || sec >= 60) return null
    const hemi = m[4]?.toUpperCase() ?? null
    const size = Math.abs(deg) + min / 60 + sec / 3600
    // The sign is read from the text: "-0°7'39"" is west, and -0 has no sign to multiply by.
    const negative = m[1].startsWith('-')
    const value = hemi === 'S' || hemi === 'W' ? -size : hemi || !negative ? size : -size
    return { value, hemi: hemi === 'O' ? 'E' : hemi }
  }
  let a = read(found[0]),
    b = read(found[1])
  if (!a || !b) return null
  const ew = (c) => c.hemi === 'E' || c.hemi === 'W',
    ns = (c) => c.hemi === 'N' || c.hemi === 'S'
  if (ew(a) || ns(b)) [a, b] = [b, a]
  if (ew(a) || ns(b)) return null
  const lat = a.value,
    lon = b.value
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null
  return [lon, lat]
}

// A lon/lat box's centre, [lon, lat], and its size on the ground in km, { width, height }.
export const bboxCentre = ([w, s, e, n]) => [(w + e) / 2, (s + n) / 2]
export function bboxSizeKm([w, s, e, n]) {
  const midLat = ((s + n) / 2) * (Math.PI / 180)
  return {
    width: ((e - w) * METRES_PER_DEGREE * Math.cos(midLat)) / 1000,
    height: ((n - s) * METRES_PER_DEGREE) / 1000,
  }
}

// The facts a dialog states about a box: its size in km and its centre, the latitude
// and longitude as magnitudes with their hemispheres ('n'/'s', 'e'/'w').
export function bboxFacts(bbox) {
  const [lon, lat] = bboxCentre(bbox),
    { width, height } = bboxSizeKm(bbox)
  return { width, height, lat: Math.abs(lat), ns: lat < 0 ? 's' : 'n', lon: Math.abs(lon), ew: lon < 0 ? 'w' : 'e' }
}

// A box moved to the one world, [west, south, east, north] with its centre within ±180°
// and its latitudes within ±90°: a box drawn on a repeated copy of the map moves back by
// whole turns. One over the 180° meridian keeps its size, west or east past ±180
// (core/longitude.js lonLatBox).
export function normalizeBox([w, s, e, n]) {
  const lat = [Math.max(-90, s), Math.min(90, n)]
  if (e - w >= 360) return [-180, lat[0], 180, lat[1]]
  const shift = -360 * Math.floor(((w + e) / 2 + 180) / 360)
  return [w + shift, lat[0], e + shift, lat[1]]
}

// A box typed as west, south, east, north within ±180°; a west above the east reaches over
// the 180° meridian ("179.9 -17 -179.9 -16", as GeoJSON writes it). → the box as
// normalizeBox gives it, or null when it is none. Over the meridian at most half the
// globe: more is a west and an east swapped by mistake.
export function boxFromDegrees([w, s, e, n]) {
  if (![w, s, e, n].every(Number.isFinite)) return null
  if (!(s < n) || s < -90 || n > 90 || Math.abs(w) > 180 || Math.abs(e) > 180 || w === e) return null
  if (w < e) return [w, s, e, n]
  return e + 360 - w <= 180 ? normalizeBox([w, s, e + 360, n]) : null
}

// The reverse: a box as those four numbers within ±180°.
export const boxToDegrees = ([w, s, e, n]) => [w < -180 ? w + 360 : w, s, e > 180 ? e - 360 : e, n]

// A box `km` a side around [lon, lat]: [west, south, east, north].
export function boxAround([lon, lat], km) {
  const half = (km * 1000) / 2
  const dLat = half / METRES_PER_DEGREE,
    dLon = half / (METRES_PER_DEGREE * Math.max(0.01, Math.cos((lat * Math.PI) / 180)))
  return normalizeBox([lon - dLon, lat - dLat, lon + dLon, lat + dLat])
}

// A box as a closed polygon ring in lon/lat, `perEdge` points to an edge, so it keeps
// its shape once projected into the project CRS (a UTM grid bends a meridian).
export function boxRing([w, s, e, n], perEdge = 8) {
  const ring = []
  const edge = (a, b) => {
    for (let i = 0; i < perEdge; i++) {
      const t = i / perEdge
      ring.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
    }
  }
  edge([w, s], [e, s])
  edge([e, s], [e, n])
  edge([e, n], [w, n])
  edge([w, n], [w, s])
  ring.push([w, s])
  return ring
}

// Place search by name: OpenStreetMap's Nominatim, asked only when the user presses
// Search (its usage policy: no search as you type, at most one request a second).
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'
export const NOMINATIM_ATTRIBUTION = 'Search by Nominatim, data © OpenStreetMap contributors'

export function placeSearchUrl(query, { limit = 6, language = 'en' } = {}) {
  const p = new URLSearchParams({ q: String(query).trim(), format: 'jsonv2', limit: String(limit) })
  if (language) p.set('accept-language', language)
  return `${NOMINATIM_URL}?${p}`
}

// Nominatim's answer as places: [{ name, kind, centre: [lon, lat], bbox: [w, s, e, n] }].
// Its boundingbox is [south, north, west, east], as strings.
export function placesFromAnswer(answer) {
  const out = []
  for (const r of Array.isArray(answer) ? answer : []) {
    const lon = Number(r?.lon),
      lat = Number(r?.lat)
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const bb = (r.boundingbox ?? []).map(Number)
    const bbox = bb.length === 4 && bb.every(Number.isFinite) ? [bb[2], bb[0], bb[3], bb[1]] : null
    out.push({
      name: String(r.display_name ?? r.name ?? ''),
      kind: String(r.type ?? r.category ?? ''),
      centre: [lon, lat],
      bbox,
    })
  }
  return out
}
