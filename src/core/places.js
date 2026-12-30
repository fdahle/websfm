// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Where a project is, in words: "Near Delft, Netherlands", "12 km from Ithaca, United
// States", from the nearest town of 5,000 people or more (GeoNames, public/places/,
// built by scripts/build-places.mjs). The table is read once, offline (the service
// worker precaches it), and nothing about the project leaves the browser.
import { unzlibSync } from 'fflate'
import { coreIo } from './coreIo.js'
import { msg } from './i18n/msg.js'
import { joinLongitudes, wrapLongitude } from './longitude.js'

export const PLACES_FILE = 'places5000.bin.z'
// Closer than this, the project is "near" the town; up to FAR_KM it is "so far from" it;
// further out (the sea, the ice, the desert) there is no town worth naming.
export const NEAR_KM = 15
export const FAR_KM = 80

// The table from the file's bytes (zlib-compressed): { lat, lon } in degrees (Float32
// is fine to 2 m), and per place its country code and name.
export function decodePlaces(compressed) {
  const raw = unzlibSync(compressed)
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const n = view.getUint32(0, true)
  const lat = new Float32Array(n)
  const lon = new Float32Array(n)
  let acc = 0
  for (let i = 0; i < n; i++) {
    acc += view.getInt32(4 + 4 * i, true)
    lat[i] = acc / 1e4
    lon[i] = view.getInt32(4 + 4 * n + 4 * i, true) / 1e4
  }
  const lines = new TextDecoder().decode(raw.subarray(4 + 8 * n)).split('\n')
  const cc = new Array(n)
  const name = new Array(n)
  for (let i = 0; i < n; i++) {
    const tab = lines[i].indexOf('\t')
    cc[i] = lines[i].slice(0, tab)
    name[i] = lines[i].slice(tab + 1)
  }
  return { n, lat, lon, cc, name }
}

const R_KM = 6371.0088
function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

// The nearest place within FAR_KM of (lon, lat): { name, cc, km } or null. The table is
// sorted by latitude, so only the band that can hold a place that close is searched.
export function nearestPlace(table, lon, lat) {
  if (!table || !Number.isFinite(lon) || !Number.isFinite(lat)) return null
  const band = FAR_KM / 111
  let lo = 0,
    hi = table.n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (table.lat[mid] < lat - band) lo = mid + 1
    else hi = mid
  }
  let best = -1,
    bestKm = Infinity
  for (let i = lo; i < table.n && table.lat[i] <= lat + band; i++) {
    const km = distanceKm(lat, lon, table.lat[i], table.lon[i])
    if (km < bestKm) {
      bestKm = km
      best = i
    }
  }
  if (best < 0 || bestKm > FAR_KM) return null
  return { name: table.name[best], cc: table.cc[best], km: bestKm }
}

// Where a set of photos was taken, as one [lon, lat]: the median of their GPS fixes (a
// stray fix does not move it), rounded to 0.001° (about 100 m), which is all a town name
// needs. Null without a usable fix.
export function photosLocation(metas) {
  const lons = [],
    lats = []
  for (const m of metas) {
    if (!m || !Number.isFinite(m.gpsLon) || !Number.isFinite(m.gpsLat)) continue
    if (m.gpsLon === 0 && m.gpsLat === 0) continue
    lons.push(m.gpsLon)
    lats.push(m.gpsLat)
  }
  if (!lons.length) return null
  const median = (a) => {
    a.sort((x, y) => x - y)
    const h = a.length >> 1
    return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2
  }
  const round = (v) => Math.round(v * 1000) / 1000
  return [round(wrapLongitude(median([...joinLongitudes(lons)]))), round(median(lats))]
}

// The words for a place found: a message, with the country as the caller names it in the
// user's language (Intl.DisplayNames in the UI; the code itself where it has no name).
export function placeMessage(hit, country = hit?.cc ?? '') {
  if (!hit) return null
  return hit.km <= NEAR_KM
    ? msg('places.near', { name: hit.name, country })
    : msg('places.from', { km: Math.round(hit.km), name: hit.name, country })
}

// The table, fetched once per session.
let loading = null
export function loadPlaces({ fetchImpl = (...a) => coreIo().fetch(...a), base } = {}) {
  if (!loading) {
    const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}
    const url = `${base ?? env.BASE_URL ?? '/'}places/${PLACES_FILE}`
    loading = (async () => {
      const res = await fetchImpl(url)
      if (!res.ok) throw new Error(`The place names could not be loaded (HTTP ${res.status})`)
      return decodePlaces(new Uint8Array(await res.arrayBuffer()))
    })()
    loading.catch(() => {
      loading = null
    })
  }
  return loading
}
