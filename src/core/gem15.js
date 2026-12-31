// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GEM-15 as a reference DEM: Google's surface (DSM) and bare-earth (DTM) heights at 15 m,
// from stereo satellite images of mostly 2022–2024, above the EGM2008 geoid. One
// Cloud-Optimised GeoTIFF per 1° cell on Google Cloud Storage, readable from a browser
// without a login; a cell without a file has no data (it does not cover the whole world:
// Russia, China, Mongolia, Greenland and Antarctica are missing). Each cell lies in its
// own UTM zone, so the windows over a box are resampled onto one grid in the zone of the
// box's centre (workers/ops/io.js fetchGem15Mosaic). Pure: plain data in, plain data out.

import { splitBox, wrapLongitude } from './longitude.js'

// The dataset is experimental and versioned: another version lies in a folder of its own.
export const GEM15_VERSION = 'gem-15_v1.1.0'
const GEM15_URL = `https://storage.googleapis.com/climate-and-sustainability/${GEM15_VERSION}`
export const GEM15_DATUM = 'geoid:EGM2008'
export const GEM15_CELL = 15 // metres

// 1σ of a height, between the spread its makers give against airborne lidar and their
// RMS error, which a few large misses dominate (surface 1.5 and 4.5 m, terrain 0.7 and 2.2 m).
export const GEM15_SIGMA = { dsm: 2, dtm: 2 }

// The credit the licence (CC BY 4.0) asks for.
export const gem15Attribution = () => 'This dataset is produced by Google (GEM-15, CC BY 4.0)'

const signed = (v) => (v < 0 ? `m${-v}` : `${v}`)
const signedP = (v) => (v < 0 ? `m${-v}` : `p${v}`)

/** The 1° cells over `bbox` (core/longitude.js lonLatBox): [{ id, west, south }]. */
export function gem15Cells(bbox) {
  const cells = new Map()
  for (const [w, s, e, n] of splitBox(bbox))
    for (let south = Math.floor(s); south < n; south++)
      for (let west = Math.floor(w); west < e; west++) {
        const id = `w${signed(west)}s${signed(south)}`
        cells.set(id, { id, west, south })
      }
  return [...cells.values()]
}

/** The file of a cell; `surface` 'dsm' (what the satellite sees) or 'dtm' (bare earth). */
export function gem15Url({ id, west, south }, surface) {
  const ten = (v) => signedP(Math.floor(v / 10) * 10)
  return `${GEM15_URL}/${ten(south)}_${ten(west)}/${id}/${surface}/zall/mosaic.tif`
}

/** The UTM CRS (WGS 84) of a box's centre. */
export function utmOf([w, s, e, n]) {
  const zone = Math.min(60, Math.floor((wrapLongitude((w + e) / 2) + 180) / 6) + 1)
  return `EPSG:${((s + n) / 2 < 0 ? 32700 : 32600) + zone}`
}

/**
 * The box's outline in another CRS: { west, south, east, north } around points along its
 * edges, which a projection bends. `project` (lon, lat) → [x, y].
 */
export function boxIn([w, s, e, n], project, steps = 8) {
  const out = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity }
  for (let k = 0; k <= steps; k++) {
    const f = k / steps
    for (const [lon, lat] of [
      [w + f * (e - w), s],
      [w + f * (e - w), n],
      [w, s + f * (n - s)],
      [e, s + f * (n - s)],
    ]) {
      const [x, y] = project(wrapLongitude(lon), lat)
      out.west = Math.min(out.west, x)
      out.east = Math.max(out.east, x)
      out.south = Math.min(out.south, y)
      out.north = Math.max(out.north, y)
    }
  }
  return out
}

/**
 * The 15 m grid over a box in metres (boxIn), on multiples of 15 m, where the cells' own
 * grids lie: cells of the same zone are copied, not resampled.
 * → { west, north, dx, dy, width, height }, or { tooWide: km } past `maxPx` cells a side.
 */
export function gem15Grid({ west, south, east, north }, { maxPx }) {
  const c = GEM15_CELL
  const gw = Math.floor(west / c) * c,
    gn = Math.ceil(north / c) * c
  const width = Math.ceil((east - gw) / c),
    height = Math.ceil((gn - south) / c)
  if (Math.max(width, height) > maxPx) return { tooWide: Math.round((Math.max(width, height) * c) / 1000) }
  return { west: gw, north: gn, dx: c, dy: c, width, height }
}

// The height of a window at (x, y) in its own CRS: bilinear between the four cell centres
// around it where all four have one, else the nearest cell's (NaN when it has none): a gap
// is never averaged into its neighbours.
function sampleAt(w, x, y) {
  const c = (x - w.west) / w.dx - 0.5,
    r = (w.north - y) / w.dy - 0.5
  if (!(c >= -0.5 && r >= -0.5 && c < w.width - 0.5 && r < w.height - 0.5)) return NaN
  const at = (cc, rr) => w.data[rr * w.width + cc]
  const c0 = Math.floor(c),
    r0 = Math.floor(r),
    fc = c - c0,
    fr = r - r0
  if (c0 >= 0 && r0 >= 0 && c0 + 1 < w.width && r0 + 1 < w.height) {
    const v =
      (at(c0, r0) * (1 - fc) + at(c0 + 1, r0) * fc) * (1 - fr) +
      (at(c0, r0 + 1) * (1 - fc) + at(c0 + 1, r0 + 1) * fc) * fr
    if (Number.isFinite(v)) return v
  }
  return at(Math.round(c), Math.round(r))
}

/**
 * The windows joined on `grid`: each cell takes the first window with a height there, NaN
 * where none has one. A window is { west, north, dx, dy, width, height, data (Float32Array,
 * rows south), project: (x, y) of the grid → [x, y] of the window, or null when they share
 * a CRS }.
 */
export function joinGem15(windows, grid, { block = 16 } = {}) {
  const out = new Float32Array(grid.width * grid.height).fill(NaN)
  for (const w of windows) {
    // Another zone's place is projected at the corners of small blocks and interpolated
    // between them: over 16 cells the curve between two zones is under a centimetre.
    for (let r0 = 0; r0 < grid.height; r0 += block)
      for (let c0 = 0; c0 < grid.width; c0 += block) {
        const corner = (c, r) => {
          const x = grid.west + (c0 + c + 0.5) * grid.dx,
            y = grid.north - (r0 + r + 0.5) * grid.dy
          return w.project ? w.project(x, y) : [x, y]
        }
        const [a, b, c, d] = [corner(0, 0), corner(block, 0), corner(0, block), corner(block, block)]
        for (let r = 0; r < block && r0 + r < grid.height; r++)
          for (let k = 0; k < block && c0 + k < grid.width; k++) {
            const i = (r0 + r) * grid.width + c0 + k
            if (Number.isFinite(out[i])) continue
            const u = k / block,
              v = r / block
            const p = (n) => (a[n] * (1 - u) + b[n] * u) * (1 - v) + (c[n] * (1 - u) + d[n] * u) * v
            out[i] = sampleAt(w, p(0), p(1))
          }
      }
  }
  return out
}
