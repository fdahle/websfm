// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The window of a reference raster to read when the whole raster is too large for one
// plane (Chrome caps one buffer at 2 GiB: a Float32 DEM of ~23,000² cells): the
// project's area, from its images' positions, with a margin. Pure: the caller passes the
// positions and the lon/lat → raster CRS transform.

import { MAX_BUFFER_BYTES } from '../bufferLimit.js'
import { METRES_PER_DEGREE } from '../constants.js'
import { joinLongitudes, lonLatBox } from '../longitude.js'

const M_PER_DEG = METRES_PER_DEGREE

/**
 * `points`: [[lon, lat], …] of the project's images (and GCPs). `toRaster(lon, lat)` →
 * [x, y] in the raster's CRS. `geoTransform`, `width`, `height`: the full raster. The
 * area is the points' box grown on each side by `marginFrac` of its extent, and by at
 * least `minMarginM` metres (an aerial image sees well past its camera; one image alone
 * has no extent). Returns { window: [x0, y0, x1, y1] in pixels of the full raster,
 * clamped to it, factor } — `factor` the whole number of cells read as one so the window
 * fits one plane at `cellBytes` a cell (1 = full resolution; a block of GCPs spanning a
 * 30 km DEM at 1 m reads at 2 m) — or { reason: 'no-points' | 'outside' }. Over the 180°
 * meridian in a raster that goes once around the globe and ends there, x1 lies past its
 * width and `around` is the number of columns in a whole turn: the window goes on at the
 * raster's first column (splitWindow). In a raster with both ends there but a gap between
 * them, one side is read and `cut` is true.
 * `turn`: how far x runs around the globe in the raster's CRS (core/crs.js xTurn), or null.
 */
export function projectRasterWindow({
  points,
  toRaster,
  geoTransform,
  width,
  height,
  cellBytes = 4,
  marginFrac = 0.5,
  minMarginM = 1000,
  turn = null,
}) {
  const box = lonLatBox(points ?? [])
  if (!box) return { reason: 'no-points' }
  let [lon0, lat0, lon1, lat1] = box
  const midLat = (lat0 + lat1) / 2
  const mLat = minMarginM / M_PER_DEG,
    mLon = minMarginM / (M_PER_DEG * Math.max(0.05, Math.cos((midLat * Math.PI) / 180)))
  const dLon = Math.max(marginFrac * (lon1 - lon0), mLon),
    dLat = Math.max(marginFrac * (lat1 - lat0), mLat)
  lon0 -= dLon
  lon1 += dLon
  lat0 = Math.max(-90, lat0 - dLat)
  lat1 = Math.min(90, lat1 + dLat)
  // The area's outline, sampled (a projection bends the box's edges), in raster pixels.
  const { originX, originY, scaleX, scaleY } = geoTransform
  const xs = [],
    ys = []
  const N = 16
  for (let i = 0; i <= N; i++) {
    const f = i / N
    for (const [lon, lat] of [
      [lon0 + f * (lon1 - lon0), lat0],
      [lon0 + f * (lon1 - lon0), lat1],
      [lon0, lat0 + f * (lat1 - lat0)],
      [lon1, lat0 + f * (lat1 - lat0)],
    ]) {
      const [x, y] = toRaster(lon, lat)
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      xs.push(x)
      ys.push(y)
    }
  }
  let r0 = Infinity,
    r1 = -Infinity
  for (const y of ys) {
    r0 = Math.min(r0, (y - originY) / scaleY)
    r1 = Math.max(r1, (y - originY) / scaleY)
  }
  const y0 = Math.max(0, Math.floor(r0)),
    y1 = Math.min(height, Math.ceil(r1))
  // Where x repeats every `turn`, the area may lie a whole turn off the raster, or on both
  // of its ends (a raster cut at the 180° meridian): the side with more of it is read.
  let x0 = 0,
    x1 = 0,
    sides = 0,
    around = null
  // Columns in a whole turn, when the raster holds one and its ends meet on a cell's edge.
  const cols = turn ? Math.round(turn / Math.abs(scaleX)) : 0
  const meets = cols > 0 && width >= cols && Math.abs(turn / Math.abs(scaleX) - cols) < 0.1
  const joined = turn ? joinLongitudes(xs, turn) : xs
  for (const by of turn ? [0, -turn, turn] : [0]) {
    let c0 = Infinity,
      c1 = -Infinity
    for (const x of joined) {
      c0 = Math.min(c0, (x + by - originX) / scaleX)
      c1 = Math.max(c1, (x + by - originX) / scaleX)
    }
    if (meets && c0 >= 0 && c0 < cols && c1 > width && c1 - c0 < cols) {
      ;[x0, x1, around] = [Math.floor(c0), Math.ceil(c1), cols]
      break
    }
    const a = Math.max(0, Math.floor(c0)),
      b = Math.min(width, Math.ceil(c1))
    if (b > a) sides++
    if (b - a > x1 - x0) [x0, x1] = [a, b]
  }
  if (!(x1 > x0 && y1 > y0)) return { reason: 'outside' }
  const fits = (cols, rows) => cols * rows * cellBytes <= MAX_BUFFER_BYTES
  if (around) {
    // Whole read cells on each side of the join, so it falls between two of them.
    for (let factor = 1; ; factor++) {
      const west = Math.min(Math.ceil((around - x0) / factor), Math.floor(around / factor)),
        east = Math.ceil((x1 - around) / factor)
      if (!fits(west + east, Math.ceil((y1 - y0) / factor))) continue
      return { window: [around - west * factor, y0, around + east * factor, y1], factor, around }
    }
  }
  let factor = 1
  while (!fits(Math.ceil((x1 - x0) / factor), Math.ceil((y1 - y0) / factor))) factor++
  return { window: [x0, y0, x1, y1], factor, ...(sides > 1 ? { cut: true } : {}) }
}

/**
 * A window ([x0, y0, x1, y1]) that may run on around the globe (`around` columns a turn) as
 * the parts to read, west to east: [{ window, width }], `width` the columns each has when
 * read `factor` cells as one.
 */
export function splitWindow([x0, y0, x1, y1], around = null, factor = 1) {
  const parts =
    around && x1 > around
      ? [
          [x0, y0, around, y1],
          [0, y0, x1 - around, y1],
        ]
      : [[x0, y0, x1, y1]]
  return parts.map((window) => ({ window, width: Math.ceil((window[2] - window[0]) / factor) }))
}
