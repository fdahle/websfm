// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Unattended GCP and camera-calibration parsing for scripts (window.websfm) and the
// command line (scripts/cli/), using the same rules and defaults as the import dialogs.
// Pure: no Vue, Pinia, OPFS or DOM.

import {
  cellNumber,
  sniffDelimiter,
  parseRows,
  guessMapping as guessGcpMapping,
  guessGcpCrs,
  buildGcps,
} from './gcp.js'
import { classifyFeatures, geoJsonToGcps, guessNameKey, looksLikeGeoJson, parseGeoJson } from './geojson.js'
import {
  guessMapping as guessSensorMapping,
  guessFocalUnit,
  buildSensors,
  planSensorImport,
  sensorImportImageIds,
} from './sensor.js'
import { metashapeSensor, readMetashapeXml } from './metashapeXml.js'
import { child, childNumber, parseXml } from './xmlLite.js'

const hasNumbers = (row) => (row ?? []).some((c) => Number.isFinite(cellNumber(c)))

/**
 * Split rows into { hasHeader, headerCells, dataRows, colCount } using `guess` without
 * positional fallback: row 0 is a header when any cell names a known column, or when row 0
 * holds no numbers at all.
 */
function splitHeader(rows, guess) {
  const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const first = rows[0] ?? []
  const named = guess(first, colCount, true, { positional: false })
  const hasHeader = Object.values(named).some((v) => v != null) || !hasNumbers(first)
  return {
    hasHeader,
    colCount,
    headerCells: hasHeader ? first : [],
    dataRows: hasHeader ? rows.slice(1) : rows,
  }
}

/**
 * Turn pre-read GeoJSON / GeoPackage / Shapefile features into GCPs + their CRS.
 * → { gcps, sourceCrs, skipped } | { error }
 */
export function parseScriptGcpFeatures(features, detectedCrs = null, { crs = null, projectCrs = 'EPSG:4326' } = {}) {
  const parsed = classifyFeatures(features, detectedCrs)
  if (!parsed.hasPoints) return { error: 'No point features found in the GCP file' }
  const gcps = geoJsonToGcps(parsed.features, guessNameKey(parsed.propertyKeys))
  if (!gcps.length) return { error: 'No usable ground control points found in the file' }
  return {
    gcps,
    sourceCrs: crs ?? parsed.sourceCrs ?? projectCrs ?? 'EPSG:4326',
    skipped: 0,
  }
}

/**
 * Parse a text GCP file (GeoJSON, or CSV / TSV / whitespace with or without a header).
 * → { gcps, sourceCrs, skipped } | { error }
 */
export function parseScriptGcps(fileName, text, { crs = null, projectCrs = 'EPSG:4326' } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { error: 'The GCP file is empty' }
  if (looksLikeGeoJson(fileName, text)) {
    const parsed = parseGeoJson(text)
    if (!parsed.hasPoints) return { error: 'No point features found in the GeoJSON file' }
    const gcps = geoJsonToGcps(parsed.features, guessNameKey(parsed.propertyKeys))
    if (!gcps.length) return { error: 'No usable ground control points found in the GeoJSON file' }
    return {
      gcps,
      sourceCrs: crs ?? parsed.sourceCrs ?? projectCrs ?? 'EPSG:4326',
      skipped: 0,
    }
  }
  const rows = parseRows(text, sniffDelimiter(text))
  if (!rows.length) return { error: 'The GCP file is empty' }
  const { hasHeader, colCount, headerCells, dataRows } = splitHeader(rows, guessGcpMapping)
  const mapping = guessGcpMapping(headerCells, colCount, hasHeader)
  const { gcps, skipped } = buildGcps(dataRows, mapping)
  if (!gcps.length) return { error: 'No ground control points or image marks could be read from the file' }
  const sourceCrs = crs ?? (hasHeader ? guessGcpCrs(headerCells, mapping) : null) ?? projectCrs ?? 'EPSG:4326'
  return { gcps, sourceCrs, skipped }
}

/**
 * Read a standalone Metashape `<calibration>` XML file (Tools ▸ Camera Calibration ▸ Save).
 * Returns a raw sensor list for `metashapeSensor`, or null if `root` is not `<calibration>`.
 */
function readStandaloneMetashapeCalibration(text) {
  let root
  try {
    root = parseXml(text)
  } catch {
    return null
  }
  if (root?.name !== 'calibration') return null
  const proj = (child(root, 'projection')?.text ?? root.attrs?.type ?? 'frame').trim().toLowerCase()
  const type = proj === 'fisheye' ? 'fisheye' : 'frame'
  const res = child(root, 'resolution')
  const width = childNumber(root, 'width') ?? (res?.attrs?.width ? Number(res.attrs.width) : null)
  const height = childNumber(root, 'height') ?? (res?.attrs?.height ? Number(res.attrs.height) : null)
  const cal = { type, class: root.attrs?.class ?? 'adjusted', width, height }
  for (const k of ['f', 'cx', 'cy', 'b1', 'b2', 'k1', 'k2', 'k3', 'k4', 'p1', 'p2', 'p3', 'p4'])
    cal[k] = childNumber(root, k) ?? 0
  const r = metashapeSensor(
    {
      id: '0',
      label: null,
      type,
      width,
      height,
      pixelSize: null,
      film: false,
      calibration: cal,
    },
    null,
  )
  return r.sensor ? [r.sensor] : []
}

/**
 * Parse a camera calibration file (delimited CSV/TSV/text as Export ▸ Calibration writes,
 * a Metashape `<document>` cameras XML, or a standalone Metashape `<calibration>` XML) and
 * plan how each sensor binds to `sensors` and `images`.
 * → { items: [{ sensor, targetId, imageIds }], skipped } | { error }
 */
export function parseScriptCalibration(fileName, text, sensors = [], images = []) {
  if (typeof text !== 'string' || !text.trim()) return { error: 'The calibration file is empty' }
  let parsed = null
  let skipped = 0

  if (/^\s*</.test(text)) {
    const standalone = readStandaloneMetashapeCalibration(text)
    if (standalone) {
      parsed = standalone
    } else {
      try {
        const doc = readMetashapeXml(text)
        parsed = []
        for (const chunk of doc.chunks ?? []) {
          for (const s of chunk.sensors ?? []) {
            const imgs = (chunk.cameras ?? []).filter((c) => c.sensorId === s.id).map((c) => c.label)
            const r = metashapeSensor(s, imgs.length ? imgs : null)
            if (r.sensor) parsed.push(r.sensor)
            else skipped++
          }
        }
      } catch (err) {
        return { error: `Could not read XML calibration: ${err?.message ?? err}` }
      }
    }
    if (!parsed?.length) return { error: 'No usable camera calibration found in the XML file' }
  } else {
    const rows = parseRows(text, sniffDelimiter(text))
    if (!rows.length) return { error: 'The calibration file is empty' }
    const { hasHeader, colCount, headerCells, dataRows } = splitHeader(rows, guessSensorMapping)
    const mapping = guessSensorMapping(headerCells, colCount, hasHeader)
    const focalUnit = guessFocalUnit(headerCells, mapping, dataRows)
    const built = buildSensors(dataRows, mapping, { focalUnit })
    parsed = built.sensors
    skipped = built.skipped
    if (!parsed.length) return { error: 'No camera calibration rows could be read from the file' }
  }

  const plan = planSensorImport(parsed, sensors, images)
  const items = parsed.map((sensor, i) => {
    const targetId = plan[i]?.target ?? null
    const imageIds = sensorImportImageIds(plan[i], sensor, targetId, parsed.length, images)
    return { sensor, targetId, imageIds }
  })
  return { items, skipped }
}
