// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Longitudes near the 180° meridian: a set of points on both sides of it (Fiji, the
// Aleutians, Chukotka) has a min and max a world apart and a median on the far side of
// the globe. These read them around their own centre instead. Inside WebSfM a box over the
// meridian stays in one piece, its west or east past ±180 (lonLatBox); it is cut in two
// (splitBox) only where it leaves: a catalogue's query, a file.

/** The circular mean of longitudes in degrees, in [-180, 180); 0 for none. */
export function centralLongitude(lons) {
  let s = 0,
    c = 0
  for (const lon of lons) {
    if (!Number.isFinite(lon)) continue
    s += Math.sin((lon * Math.PI) / 180)
    c += Math.cos((lon * Math.PI) / 180)
  }
  if (!s && !c) return 0
  return wrapLongitude((Math.atan2(s, c) * 180) / Math.PI)
}

/** A longitude in [-180, 180). */
export const wrapLongitude = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180

/** `lon` moved by whole turns into [ref − 180, ref + 180): next to `ref`, past ±180 if need be. */
export const unwrapLongitude = (lon, ref) => ref + wrapLongitude(lon - ref)

/** `x` moved by whole turns next to `centre` (within half a turn of it); a value there already is kept exactly. */
export function nextTo(x, centre, turn = 360) {
  return Math.abs(x - centre) <= turn / 2 ? x : x - turn * Math.round((x - centre) / turn)
}

/**
 * Longitudes that can be compared: as they are, or, when they lie on both sides of ±180,
 * joined over it. The cut is their widest gap, so the span is the smallest that holds
 * them all; its centre lies in [-180, 180), and some values past ±180. `turn`: the length
 * of a whole turn in the values' unit (xTurn of core/crs.js for a map's x).
 */
export function joinLongitudes(lons, turn = 360) {
  let lo = Infinity,
    hi = -Infinity
  for (const lon of lons) {
    if (lon < lo) lo = lon
    if (lon > hi) hi = lon
  }
  if (!(hi - lo > turn / 2)) return lons
  const sorted = [...lons].filter(Number.isFinite).sort((a, b) => a - b)
  let gap = turn - (hi - lo),
    cut = 0
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i] - sorted[i - 1] > gap) {
      gap = sorted[i] - sorted[i - 1]
      cut = i
    }
  if (!cut) return lons
  const west = sorted[cut]
  const back = (west + sorted[cut - 1] + turn) / 2 >= turn / 2 ? turn : 0
  return lons.map((lon) => (lon < west ? lon + turn : lon) - back)
}

/**
 * The lon/lat box of [lon, lat] points, [west, south, east, north], or null for none.
 * Always west ≤ east: over the 180° meridian one of them lies past ±180 (its centre does
 * not). splitBox gives the parts a service or a file within ±180 takes.
 */
export function lonLatBox(points) {
  const ok = points.filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]))
  if (!ok.length) return null
  const lons = joinLongitudes(ok.map((p) => p[0]))
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity
  ok.forEach(([, lat], i) => {
    w = Math.min(w, lons[i])
    e = Math.max(e, lons[i])
    s = Math.min(s, lat)
    n = Math.max(n, lat)
  })
  return [w, s, e, n]
}

/** Whether values (longitudes, or a map's x with its `turn`) lie on both sides of ±180°, or past it. */
export const overMeridian = (xs, turn = 360) =>
  joinLongitudes(xs.filter(Number.isFinite), turn).some((x) => Math.abs(x) > turn / 2)

/** Whether a box (lonLatBox) reaches over the 180° meridian. */
export const crossesAntimeridian = (box) => !!box && (box[0] < -180 || box[2] > 180)

/** A box (lonLatBox) as the one or two boxes within ±180 that cover it. */
export function splitBox([w, s, e, n]) {
  if (e - w >= 360) return [[-180, s, 180, n]]
  if (w < -180)
    return [
      [w + 360, s, 180, n],
      [-180, s, e, n],
    ]
  if (e > 180)
    return [
      [w, s, 180, n],
      [-180, s, e - 360, n],
    ]
  return [[w, s, e, n]]
}
