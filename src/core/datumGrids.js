// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Datum grid shift files the user loaded (an NTv2 .gsb, or PROJ's GeoTIFF grids from
// cdn.proj.org), kept in app storage by the name a definition gives in `+nadgrids`
// (coreIo readDatumGrid) and read into proj4 here, on the page and in each worker.
// core/crs.js decides which definitions keep their grid; a worker that hands the page's
// definition to proj4 calls loadDatumGrids first. Apart from crs.js, so a worker or a
// Node script reaches it without the CRS catalogue.
import proj4 from 'proj4'
import { coreIo } from './coreIo.js'
import { msg, userError } from './i18n/msg.js'

const loadedGrids = new Set()
const absentGrids = new Set() // looked up in storage and not there, this session

/** Whether the grid `name` is read into proj4. */
export const gridLoaded = (name) => loadedGrids.has(name)

/** Forget which grids were read or looked up (they were removed from storage). */
export function clearGrids() {
  loadedGrids.clear()
  absentGrids.clear()
}

/** The grid files a definition must have (`+nadgrids`, not the optional `@` ones). */
export function mandatoryGrids(def) {
  const m = /\+nadgrids=("[^"]+"|\S+)/.exec(def ?? '')
  if (!m) return []
  return m[1]
    .replace(/"/g, '')
    .split(',')
    .filter((g) => g && !g.startsWith('@') && g !== 'null')
}

// A TIFF starts II*\0 or MM\0*; an NTv2 file with its first record's key, NUM_OREC.
function gridKind(bytes) {
  const b = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength))
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)) return 'tiff'
  if (String.fromCharCode(...b) === 'NUM_OREC') return 'ntv2'
  return null
}

// Read a grid into proj4 under `name`; throws a message when the bytes are not one.
export async function readGrid(name, bytes) {
  const buffer = bytes instanceof ArrayBuffer ? bytes : bytes.slice().buffer
  const kind = gridKind(buffer)
  let grid
  try {
    if (kind === 'ntv2') grid = proj4.nadgrid(name, buffer)
    else if (kind === 'tiff') {
      const { fromArrayBuffer } = await import('geotiff')
      grid = await proj4.nadgrid(name, await fromArrayBuffer(buffer)).ready
    }
  } catch {
    grid = null
  }
  const nodes = grid?.subgrids?.reduce((n, g) => n + (g.cvs?.length ?? 0), 0) ?? 0
  if (!nodes) throw userError(msg('crs.grid.unreadable', { name }))
  loadedGrids.add(name)
  absentGrids.delete(name)
  return { subgrids: grid.subgrids.length, nodes }
}

/**
 * Load the stored grids a definition names, once each: a worker calls it before it
 * hands the page's definition to proj4 (core/crs.js projDefinition), crs.js before it
 * defines a code.
 */
export async function loadDatumGrids(def) {
  for (const name of mandatoryGrids(def)) {
    if (loadedGrids.has(name) || absentGrids.has(name)) continue
    const bytes = await coreIo()
      .readDatumGrid(name)
      .catch(() => null)
    if (!bytes) {
      absentGrids.add(name)
      continue
    }
    await readGrid(name, bytes).catch(() => absentGrids.add(name))
  }
}

// Datum shifts for definitions that need a grid file WebSfM does not have: the EPSG
// dataset's Helmert transformation to WGS 84 for that datum (position vector, metres,
// arc-seconds, ppm), keyed by the grid file the definition names. Metre-level where the
// grid is centimetre-level: crsDatumFallback says so, and the CRS picker warns.
//   OSTN15 → OSGB36 (EPSG:1314), BETA2007 → DHDN (EPSG:1777), nzgd2kgrid → NZGD49
//   (EPSG:1564), National 84 → AGD84 (EPSG:1236), the NAD27 → NAD83 grids → NAD27,
//   conterminous US mean (EPSG:1173).
const HELMERT_FOR_GRID = [
  [/OSTN15/i, 'OSGB36', '446.448,-125.157,542.06,0.15,0.247,0.842,-20.489'],
  [/BETA2007/i, 'DHDN', '598.1,73.7,418.2,0.202,0.045,-2.455,6.7'],
  [/nzgd2kgrid/i, 'NZGD49', '59.47,-5.04,187.44,0.47,-0.1,1.024,-4.5993'],
  [/National_?\s?84/i, 'AGD84', '-117.763,-51.51,139.061,0.292,0.443,0.277,-0.191'],
  [/NTv2_0|CQ77NA83|May76v20|NB7783v2|conus|ntv1_can/i, 'NAD27', '-8,160,176'],
]

// A definition with a mandatory grid shift we have a Helmert transformation for: the grid
// replaced by it. → { def, datum } or null.
export function helmertForGridDef(def) {
  const m = /\+nadgrids=("[^"]+"|\S+)/.exec(def ?? '')
  if (!m) return null
  const grids = m[1].replace(/"/g, '').split(',')
  const grid = grids.find((g) => !g.startsWith('@'))
  if (!grid) return null
  const hit = HELMERT_FOR_GRID.find(([re]) => re.test(grid))
  if (!hit) return null
  return { def: def.replace(m[0], `+towgs84=${hit[2]}`), datum: hit[1], grid }
}

// A grid covers its datum's area only: outside it proj4 gives NaN. There a point is
// placed by the EPSG Helmert transformation that stands in for the grid, as it was before
// the grid was loaded. → the Helmert definition, or null.
export function gridEdgeDef(def) {
  return mandatoryGrids(def).length ? (helmertForGridDef(def)?.def ?? null) : null
}
