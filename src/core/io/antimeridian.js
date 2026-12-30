// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Vector geometry over the 180° meridian, cut there into parts for a file (RFC 7946
// §3.1.9): a reader draws the edge from 179.9° to -179.9° across the whole map otherwise.
// Pure: GeoJSON in, GeoJSON out.

import { nextTo } from '../longitude.js'

// A path with every x next to the one before, so it runs over the meridian in one piece.
// The first lies within ±half a turn.
function unwrapped(path, turn) {
  let x = 0
  return path.map((c) => {
    x = nextTo(c[0], x, turn)
    return [x, ...c.slice(1)]
  })
}

// Where p → q meets x = `at`, its other coordinates in proportion.
const crossing = (p, q, at) => {
  const t = (at - p[0]) / (q[0] - p[0])
  return [at, ...p.slice(1).map((v, i) => v + (q[i + 1] - v) * t)]
}

const area2 = (ring) =>
  ring.reduce((s, p, i) => {
    const q = ring[(i + 1) % ring.length]
    return s + p[0] * q[1] - q[0] * p[1]
  }, 0)

function inRing([x, y], ring) {
  let inside = false
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    if (p[1] > y !== q[1] > y && x < p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])) inside = !inside
  })
  return inside
}

// The rings (open) of a polygon on one side of x = `at` (`side` 1 east of it, -1 west).
// Each ring falls into the runs on that side, which start and end on the line; along the
// line the polygon's inside lies between the 1st and 2nd end, the 3rd and 4th …, so each
// run goes on at the end beside its own. A concave polygon so gives a ring per piece.
function sideOf(rings, at, side) {
  const whole = [],
    runs = []
  for (const ring of rings) {
    const inside = ring.map((p) => side * (p[0] - at) > 0)
    const start = inside.findIndex((v, i) => v && !inside[(i + ring.length - 1) % ring.length])
    if (start < 0) {
      if (inside[0]) whole.push(ring)
      continue
    }
    let run = null
    for (let k = 0; k < ring.length; k++) {
      const i = (start + k) % ring.length,
        p = ring[i],
        before = ring[(i + ring.length - 1) % ring.length],
        after = ring[(i + 1) % ring.length]
      if (!inside[i]) continue
      run ??= [crossing(before, p, at)]
      run.push(p)
      if (inside[(i + 1) % ring.length]) continue
      run.push(crossing(p, after, at))
      runs.push(run)
      run = null
    }
  }
  const ends = runs.flatMap((run, r) => [
    { r, first: true, y: run[0][1] },
    { r, first: false, y: run.at(-1)[1] },
  ])
  ends.sort((a, b) => a.y - b.y)
  const nextRun = new Map()
  for (let i = 0; i + 1 < ends.length; i += 2) {
    const [a, b] = [ends[i], ends[i + 1]]
    nextRun.set(a.first ? b.r : a.r, a.first ? a.r : b.r)
  }
  const joined = [],
    done = new Set()
  for (let r = 0; r < runs.length; r++) {
    const ring = []
    for (let k = r; k != null && !done.has(k); k = nextRun.get(k)) {
      done.add(k)
      ring.push(...runs[k])
    }
    if (ring.length) joined.push(ring)
  }
  return { whole, joined }
}

const closed = (ring) => [...ring, ring[0]]

// A polygon's rings as the polygons they are cut into, or null when it needs no cut.
function cutPolygon(rings, turn) {
  const half = turn / 2
  const open = rings.map((r) => {
    const last = r.at(-1)
    return r.length > 1 && r[0][0] === last[0] && r[0][1] === last[1] ? r.slice(0, -1) : r
  })
  if (!open[0]?.length) return null
  const outer = unwrapped(open[0], turn)
  const first = outer[0],
    end = nextTo(first[0], outer.at(-1)[0], turn)
  // Its edge goes around the globe: the pole is inside, and the polygon is closed along it.
  if (Math.abs(end - first[0]) > half) {
    const pole = (Math.sign(outer.reduce((s, p) => s + p[1], 0)) || 1) * (turn / 4)
    outer.push([end, first[1]], [end, pole], [first[0], pole])
  }
  const xs = outer.map((p) => p[0])
  const west = Math.min(...xs),
    east = Math.max(...xs)
  if (west >= -half && east <= half && xs.every((x, i) => x === open[0][i]?.[0])) return null
  const centre = (west + east) / 2
  // Holes run the other way round, which the joining along the cut relies on.
  const sign = Math.sign(area2(outer))
  const holes = open.slice(1).map((r) => {
    const h = unwrapped(r, turn)
    const by = nextTo(h[0][0], centre, turn) - h[0][0]
    const moved = h.map(([x, ...rest]) => [x + by, ...rest])
    return Math.sign(area2(moved)) === sign ? moved.reverse() : moved
  })
  const all = [outer, ...holes]
  const at = west < -half ? -half : east > half ? half : null
  if (at == null) return [all.map(closed)]
  const out = []
  for (const side of [-1, 1]) {
    // What lies past the meridian is counted from the other end.
    const by = side === Math.sign(at) ? -Math.sign(at) * turn : 0
    const { whole, joined } = sideOf(all, at, side)
    const rings = [...whole, ...joined]
    const polygons = rings.filter((r) => Math.sign(area2(r)) === sign).map((r) => [r])
    for (const hole of rings.filter((r) => Math.sign(area2(r)) === -sign))
      (polygons.find(([o]) => inRing(hole[0], o)) ?? polygons[0])?.push(hole)
    for (const p of polygons) out.push(p.map((r) => closed(r.map(([x, ...rest]) => [x + by, ...rest]))))
  }
  return out.length ? out : null
}

// A line's parts between its crossings, each within ±half a turn.
function cutLine(path, turn) {
  const half = turn / 2
  const parts = [[]]
  path.forEach((c, i) => {
    const p = path[i - 1]
    if (p && Math.abs(c[0] - p[0]) > half) {
      const at = p[0] > c[0] ? half : -half
      const q = [c[0] + 2 * at, ...c.slice(1)]
      const rest = (p[0] === q[0] ? c : crossing(p, q, at)).slice(1)
      if (p[0] !== at) parts.at(-1).push([at, ...rest])
      parts.push(c[0] === -at ? [] : [[-at, ...rest]])
    }
    parts.at(-1).push(c)
  })
  return parts.filter((p) => p.length > 1)
}

/**
 * A GeoJSON geometry with x in longitude (or a map's x that repeats every `turn`, core/crs.js
 * xTurn), each within ±half a turn, cut at the 180° meridian where it lies over it: a Polygon
 * may become a MultiPolygon, a LineString a MultiLineString. One that does not is returned as
 * it is, as is any geometry without a `turn`.
 */
export function cutGeometry(geometry, turn = 360) {
  if (!geometry || !turn) return geometry
  const { type, coordinates } = geometry
  if (type === 'Polygon' || type === 'MultiPolygon') {
    const polygons = type === 'Polygon' ? [coordinates] : coordinates
    const cut = polygons.map((p) => cutPolygon(p, turn))
    if (cut.every((c) => !c)) return geometry
    const all = cut.flatMap((c, i) => c ?? [polygons[i]])
    return all.length === 1 ? { type: 'Polygon', coordinates: all[0] } : { type: 'MultiPolygon', coordinates: all }
  }
  if (type === 'LineString' || type === 'MultiLineString') {
    const lines = type === 'LineString' ? [coordinates] : coordinates
    if (!lines.some((l) => l.some((c, i) => i && Math.abs(c[0] - l[i - 1][0]) > turn / 2))) return geometry
    const all = lines.flatMap((l) => cutLine(l, turn))
    return all.length === 1
      ? { type: 'LineString', coordinates: all[0] }
      : { type: 'MultiLineString', coordinates: all }
  }
  return geometry
}

/** A FeatureCollection with every geometry cut (cutGeometry). */
export const cutFeatures = (fc, turn = 360) =>
  turn ? { ...fc, features: fc.features.map((f) => ({ ...f, geometry: cutGeometry(f.geometry, turn) })) } : fc
