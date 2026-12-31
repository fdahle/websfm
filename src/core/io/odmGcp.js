// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The `gcp_list.txt` format of OpenDroneMap, read.
//
// The first line names the coordinate system (`EPSG:32617`, a PROJ string, or
// `WGS84 UTM 17N`). Each further line is one mark of a point in a photo:
//
//   x  y  z  pixelX  pixelY  photoName  [pointName]
//
// separated by spaces or tabs, with pixel (0, 0) at the top left corner of the photo, as
// marks are kept here (core/sfm/pixelConvention.js). A point name that starts with
// `CHK-` is a check point. Lines of the same coordinates without a name are one point.
//
// Pure: plain data in, plain data out. The coordinates stay in the file's own system.

import { cellNumber } from './gcp.js'
import { basename } from './nameMatch.js'

export const CHECK_PREFIX = 'CHK-'

// What tells where an unquoted photo name with spaces ends.
const PHOTO_EXT = /\.(jpe?g|png|tiff?|webp|bmp|gif|dng|heic|heif|avif|jp2|cr2|cr3|nef|arw|orf|rw2|raf)$/i

const UNNAMED_PREFIX = 'GCP-'
// How many lines of a file are tried when it is asked whether it has this format.
const SNIFF_ROWS = 20

/**
 * The coordinate system a first line names, or null.
 * @returns {{ crs: string, def: string|null, geographic: boolean }|null}  `def` is the PROJ
 *   string of a system that has no code here; `crs` is then that string too
 */
export function parseProjectionLine(line) {
  const s = String(line ?? '').trim()
  const epsg = /^EPSG\s*:\s*(\d+)$/i.exec(s)
  if (epsg) return { crs: `EPSG:${epsg[1]}`, def: null, geographic: false }
  const utm = /^WGS\s*84\s+UTM\s+(\d{1,2})\s*([NS])$/i.exec(s)
  if (utm) {
    const zone = Number(utm[1])
    if (zone < 1 || zone > 60) return null
    const hemisphere = utm[2].toUpperCase() === 'S' ? 327 : 326
    return { crs: `EPSG:${hemisphere}${String(zone).padStart(2, '0')}`, def: null, geographic: false }
  }
  if (!/^\+proj=\S/.test(s)) return null
  const def = s.replace(/\s+/g, ' ')
  return { crs: def, def, geographic: /\+proj=(longlat|latlong)\b/.test(def) }
}

const tokensOf = (line) =>
  [...line.matchAll(/"([^"]*)"|\S+/g)].map((m) => ({
    value: m[1] ?? m[0],
    quoted: m[1] != null,
    start: m.index,
    end: m.index + m[0].length,
  }))

const openQuote = (token) => !token.quoted && token.value.startsWith('"')

/**
 * One data line.
 * @returns {{ error: 'fields'|'number'|'quote' } | { x: number, y: number, z: number,
 *   px: number, py: number, photo: string, name: string, extra: boolean }}
 *   `name` is '' when the line names no point; `extra` when columns after it were not read
 */
export function parseOdmRow(line) {
  const tokens = tokensOf(line)
  if (tokens.length < 6) return { error: 'fields' }
  const [x, y, z, px, py] = tokens.slice(0, 5).map((t) => cellNumber(t.value))
  if (![x, y, z, px, py].every(Number.isFinite)) return { error: 'number' }
  const first = tokens[5]
  if (openQuote(first)) return { error: 'quote' }
  // A photo name with spaces reaches to the first word that ends like an image file.
  let last = 5
  if (!first.quoted) {
    const end = tokens.findIndex((t, i) => i >= 5 && (t.quoted || PHOTO_EXT.test(t.value)))
    if (end > 5 && !tokens[end].quoted) last = end
  }
  const photo = last === 5 ? first.value : line.slice(first.start, tokens[last].end)
  if (!photo) return { error: 'fields' }
  let rest = tokens.slice(last + 1)
  const comment = rest.findIndex((t) => !t.quoted && t.value.startsWith('#'))
  if (comment >= 0) rest = rest.slice(0, comment)
  if (rest[0] && openQuote(rest[0])) return { error: 'quote' }
  return { x, y, z, px, py, photo, name: rest[0]?.value.trim() ?? '', extra: rest.length > 1 }
}

// The lines that hold something, with their numbers in the file.
function* contentLines(text) {
  let number = 0
  for (const m of String(text).matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)) {
    number++
    const line = m[1].replace(/^\uFEFF/, '').trim()
    if (line && !line.startsWith('#')) yield { number, line }
  }
}

/**
 * Whether a text is a GCP list of this format: a coordinate-system line followed by mark
 * lines (a camera position file starts with the same line, but its rows start with a
 * photo name). A file named `gcp_list.txt` is taken at its name, so that a line it gets
 * wrong is reported and not read as a table header.
 */
export function looksLikeOdmGcp(text, fileName = '') {
  const listName = /^gcp_list\.txt$/i.test(basename(fileName))
  let projection = null,
    seen = 0
  for (const { line } of contentLines(text)) {
    if (!seen++) {
      projection = parseProjectionLine(line)
      if (projection && listName) return true
      if (!projection && !listName) return false
      continue
    }
    if (!parseOdmRow(line).error) return true
    if (seen > SNIFF_ROWS) return false
  }
  return !!projection && seen === 1
}

const samePlace = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z

function addMark(point, mark) {
  if (!point.marks.some((m) => m.imageName === mark.imageName && m.px === mark.px && m.py === mark.py))
    point.marks.push(mark)
}

// Lines into points: by name, or by place for lines without one. A nameless place that
// is that of exactly one named point is that point.
function groupPoints(rows, errors) {
  const points = [],
    named = new Map(),
    unnamed = new Map()
  for (const row of rows) {
    const map = row.name ? named : unnamed
    const key = row.name || `${row.x} ${row.y} ${row.z}`
    let point = map.get(key)
    if (!point) {
      point = { name: row.name, x: row.x, y: row.y, z: row.z, marks: [] }
      map.set(key, point)
      points.push(point)
    } else if (!samePlace(point, row)) {
      errors.push({ line: row.line, code: 'conflict', text: row.text })
      continue
    }
    addMark(point, { imageName: row.photo, px: row.px, py: row.py })
  }
  const merged = new Set()
  for (const point of unnamed.values()) {
    const same = [...named.values()].filter((p) => samePlace(p, point))
    if (same.length !== 1) continue
    for (const mark of point.marks) addMark(same[0], mark)
    merged.add(point)
  }
  return points.filter((p) => !merged.has(p))
}

/**
 * Read a GCP list.
 * @returns {{
 *   crs: string|null, def: string|null, geographic: boolean,
 *   gcps: { name: string, generatedName: boolean, role: 'control'|'check', x: number,
 *     y: number, z: number, observations: { imageName: string, px: number, py: number }[] }[],
 *   errors: { line: number, code: 'projection'|'fields'|'number'|'quote'|'conflict', text: string }[],
 *   warnings: { line: number, code: 'extraColumns', text: string }[] }}
 *   `crs` null: the first line names no system. `errors` are the lines left out (a first
 *   line that is a mark is reported and still read).
 */
export function parseOdmGcp(text) {
  const rows = [],
    errors = [],
    warnings = []
  let projection = null,
    first = true
  for (const { number, line } of contentLines(text)) {
    const row = parseOdmRow(line)
    if (first) {
      first = false
      projection = parseProjectionLine(line)
      if (projection) continue
      errors.push({ line: number, code: 'projection', text: line })
      if (row.error) continue
    }
    if (row.error) {
      errors.push({ line: number, code: row.error, text: line })
      continue
    }
    if (row.extra) warnings.push({ line: number, code: 'extraColumns', text: line })
    rows.push({ ...row, line: number, text: line })
  }
  const points = groupPoints(rows, errors)
  const taken = new Set(points.map((p) => p.name.toLowerCase()))
  let n = 1
  const gcps = points.map((p) => {
    let name = p.name
    if (!name) {
      while (taken.has(`${UNNAMED_PREFIX}${n}`.toLowerCase())) n++
      name = `${UNNAMED_PREFIX}${n++}`
    }
    return {
      name,
      generatedName: !p.name,
      role: name.startsWith(CHECK_PREFIX) ? 'check' : 'control',
      x: p.x,
      y: p.y,
      z: p.z,
      observations: p.marks,
    }
  })
  return {
    crs: projection?.crs ?? null,
    def: projection?.def ?? null,
    geographic: projection?.geographic ?? false,
    gcps,
    errors: errors.sort((a, b) => a.line - b.line),
    warnings,
  }
}
