// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Searchable EPSG coordinate-reference-system registry.
//
// The full index is deliberately loaded on demand: most sessions never open a
// CRS picker, and parsing several thousand records during application startup
// would be wasteful. Only horizontal CRSs are offered because WebSfM's working
// CRS is an x/y system; vertical-only and geocentric CRSs cannot be used safely.
import registryUrl from 'epsg-index/all.json?url'
import { coreIo } from './coreIo.js'
import { epsgToWkt } from './products/wkt.js'

const HORIZONTAL_KINDS = new Set(['CRS-PROJCRS', 'CRS-GEOGCRS', 'CRS-GEOG3DCRS'])

let registryPromise = null
let recordsByCode = null

function worldExtent(bbox) {
  // epsg-index stores [north, west, south, east].
  if (!Array.isArray(bbox) || bbox.length !== 4 || bbox.some((n) => !Number.isFinite(n))) return undefined
  return [bbox[1], bbox[2], bbox[3], bbox[0]]
}

export function normaliseCrsRecord(record) {
  return {
    code: `EPSG:${record.code}`,
    name: record.name || `EPSG:${record.code}`,
    area: record.area || '',
    unit: record.unit || '',
    def: record.proj4 || record.wkt || '',
    // The record's OGC WKT1 (EPSG's own), for a file's CRS (crsWkt).
    wkt: record.wkt || '',
    geographic: record.kind === 'CRS-GEOGCRS' || record.kind === 'CRS-GEOG3DCRS',
    worldExtent: worldExtent(record.bbox),
  }
}

export async function loadCrsRegistry() {
  if (!registryPromise) {
    // Keep the catalog as a static JSON asset. Bundling it as an object-literal
    // JavaScript chunk inflated it and triggered the large-chunk warning even though
    // it was already lazy. The hashed local URL remains offline-capable.
    registryPromise = coreIo()
      .fetch(registryUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load the CRS catalog (${response.status})`)
        return response.json()
      })
      .then((index) =>
        Object.values(index)
          .filter((record) => HORIZONTAL_KINDS.has(record.kind) && (record.proj4 || record.wkt))
          .map(normaliseCrsRecord),
      )
      .catch((error) => {
        // Don't memoise a failure (e.g. a first load while offline): the next call retries.
        registryPromise = null
        throw error
      })
  }
  return registryPromise
}

/** The catalog record for `code` ('EPSG:28992'), or null when the catalog lacks it. */
export async function findCrsRecord(code) {
  const records = await loadCrsRegistry()
  if (!recordsByCode) recordsByCode = new Map(records.map((record) => [record.code, record]))
  return recordsByCode.get(code) ?? null
}

function searchable(record) {
  return `${record.code} ${record.name} ${record.area}`.toLocaleLowerCase()
}

// Rank exact code/name matches first, then prefixes, then general token matches.
// Requiring every token makes searches such as "wgs 84 netherlands" useful
// without flooding the result list.
export function searchCrsRecords(records, query, limit = 12) {
  const q = query
    .trim()
    .toLocaleLowerCase()
    .replace(/^epsg\s*:\s*/, '')
  if (!q) return records.slice(0, limit)
  const tokens = q.split(/\s+/).filter(Boolean)

  return records
    .map((record) => {
      const code = record.code.replace(/^EPSG:/i, '').toLocaleLowerCase()
      const name = record.name.toLocaleLowerCase()
      const text = searchable(record)
      if (!tokens.every((token) => text.includes(token))) return null
      let score = 4
      if (code === q) score = 0
      else if (name === q) score = 1
      else if (code.startsWith(q)) score = 2
      else if (name.startsWith(q)) score = 3
      return { record, score }
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score || a.record.name.localeCompare(b.record.name))
    .slice(0, limit)
    .map(({ record }) => record)
}

/**
 * OGC WKT1 for a CRS code ('EPSG:3031' or 3031), for a `.prj` sidecar or a COPC/LAS
 * header: the built template where one exists (WGS 84, WGS 84 UTM), else the EPSG
 * catalog's own WKT. Null when neither has it.
 */
export async function crsWkt(code) {
  const n = typeof code === 'number' ? code : Number(/^EPSG:(\d+)$/i.exec(String(code ?? ''))?.[1])
  if (!Number.isInteger(n)) return null
  const built = epsgToWkt(n)
  if (built) return built
  const rec = await findCrsRecord(`EPSG:${n}`).catch(() => null)
  return rec?.wkt ? withoutGridExtension(rec.wkt) : null
}

// The catalog's WKT for a datum with a grid shift (OSGB36, NAD27 and ~300 more) names the
// grid file, EXTENSION["PROJ4_GRIDS","OSTN15_NTv2_OSGBtoETRS.gsb"]. GDAL then needs that
// file only to read the CRS and refuses it where the grid is not installed; without
// the extension it identifies the EPSG code and picks its own transformation, as from
// an ESRI .prj, which never carries it. A file's CRS names the CRS, not a transformation.
export function withoutGridExtension(wkt) {
  return wkt.replace(/,EXTENSION\["PROJ4_GRIDS","[^"]*"\]/g, '')
}
