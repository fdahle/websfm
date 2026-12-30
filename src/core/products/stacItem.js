// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A STAC Item (SpatioTemporal Asset Catalog, stacspec.org, version 1.0.0) for an
// exported DEM or orthophoto: a small JSON file beside the raster that catalogues,
// data portals and QGIS's STAC browser read for its footprint, CRS, grid, capture
// dates, resolution and the software that made it. Pure: plain data in, an object out.

import { nextTo, wrapLongitude } from '../longitude.js'

export const STAC_VERSION = '1.0.0'
const PROJECTION_EXT = 'https://stac-extensions.github.io/projection/v2.0.0/schema.json'
const RASTER_EXT = 'https://stac-extensions.github.io/raster/v1.1.0/schema.json'
const PROCESSING_EXT = 'https://stac-extensions.github.io/processing/v1.2.0/schema.json'

// The file an export writes for a raster `format`: its extension and media type, or
// null for exports a STAC Item does not describe as one file (web tiles, the support layer).
export function rasterAssetFile(kind, format) {
  if (format === 'cog') return { ext: 'tif', type: 'image/tiff; application=geotiff; profile=cloud-optimized' }
  if (format === 'geotiff') return { ext: 'tif', type: 'image/tiff; application=geotiff' }
  if (format === 'asc') return { ext: 'asc', type: 'text/plain' }
  if (format === 'png') return { ext: 'png', type: 'image/png' }
  if (format === 'jpeg') return { ext: 'jpg', type: 'image/jpeg' }
  return null
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d
const iso = (s) => new Date(s * 1000).toISOString()

// The part of a lon/lat ring (open) on one side of the meridian `at`: `side` 1 east of it,
// −1 west (Sutherland–Hodgman against one line).
function clipAtLongitude(ring, at, side) {
  const out = []
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    const inP = side * (p[0] - at) >= 0,
      inQ = side * (q[0] - at) >= 0
    if (inP) out.push(p)
    if (inP !== inQ) out.push([at, p[1] + ((q[1] - p[1]) * (at - p[0])) / (q[0] - p[0])])
  })
  return out
}

/**
 * A quadrilateral's corners in longitude and latitude (each within ±180) as GeoJSON has it
 * (RFC 7946 §3.1.9, §5.2, §5.3): { bbox, geometry }. Over the 180° meridian the polygon
 * is cut there into two, and the bbox runs from its west edge to a smaller east; around a
 * pole it is closed along the map's edge and spans every longitude.
 */
export function lonLatFootprint(corners) {
  const closed = (ring) => [...ring, ring[0]].map(([x, y]) => [round(x, 7), round(y, 7)])
  const lats = corners.map((c) => c[1])
  const south = Math.min(...lats),
    north = Math.max(...lats)
  // Around the ring by the shorter way from corner to corner.
  let lon = corners[0][0]
  const ring = [corners[0]]
  for (let i = 1; i < corners.length; i++) {
    lon = nextTo(corners[i][0], lon)
    ring.push([lon, corners[i][1]])
  }
  if (Math.abs(nextTo(corners[0][0], lon) - corners[0][0]) > 180) {
    // A whole turn: the pole is inside.
    const pole = lats[0] < 0 ? -90 : 90
    const pts = corners.map(([x, y]) => [wrapLongitude(x), y]).sort((a, b) => a[0] - b[0])
    const [first, last] = [pts[0], pts[pts.length - 1]]
    const edge = last[1] + ((first[1] - last[1]) * (180 - last[0])) / (first[0] + 360 - last[0])
    const around = [[-180, edge], ...pts, [180, edge], [180, pole], [-180, pole]]
    return {
      bbox: [-180, pole < 0 ? -90 : south, 180, pole < 0 ? north : 90].map((v) => round(v, 7)),
      geometry: { type: 'Polygon', coordinates: [closed(pole < 0 ? around.reverse() : around)] },
    }
  }
  // One that only touches the meridian from its far side is on this one.
  const xs = ring.map((c) => c[0])
  const turn = Math.max(...xs) <= -180 ? 360 : Math.min(...xs) >= 180 ? -360 : 0
  for (const c of ring.keys()) ring[c] = [ring[c][0] + turn, ring[c][1]]
  const west = Math.min(...xs) + turn,
    east = Math.max(...xs) + turn
  if (west >= -180 && east <= 180)
    return {
      bbox: [west, south, east, north].map((v) => round(v, 7)),
      geometry: { type: 'Polygon', coordinates: [closed(ring)] },
    }
  const at = west < -180 ? -180 : 180
  const beyond = (r) => r.map(([x, y]) => [x - 2 * at, y])
  const inside = clipAtLongitude(ring, at, -Math.sign(at)),
    outside = beyond(clipAtLongitude(ring, at, Math.sign(at)))
  const [westPart, eastPart] = at > 0 ? [inside, outside] : [outside, inside]
  return {
    bbox: [west < -180 ? west + 360 : west, south, east > 180 ? east - 360 : east, north].map((v) => round(v, 7)),
    geometry: { type: 'MultiPolygon', coordinates: [[closed(westPart)], [closed(eastPart)]] },
  }
}

/**
 * @param {object} o
 * @param {string} o.id            the item id: the exported file's name without extension
 * @param {'dem'|'ortho'} o.kind
 * @param {string} o.title
 * @param {string} o.crs           the raster's CRS code ("EPSG:32632")
 * @param {Array<[number, number]>} o.corners  the raster's four corners in longitude, latitude
 * @param {{ width:number, height:number, originX:number, originY:number, gsd:number }|null} o.grid
 *   the written grid in its CRS (top-left corner), or null when the export resampled it
 * @param {number|null} o.gsd      ground sample distance in metres
 * @param {[number, number]|null} o.captured  first and last capture time, seconds since 1970
 * @param {string} o.created       ISO time of the export
 * @param {string} o.software      "WebSfM 1.2.0"
 * @param {{ href:string, type:string }} o.asset
 * @param {object} [o.band]        { nodata, unit } for a DEM
 * @param {string|null} [o.verticalDatum]
 * @param {string|null} [o.description]  the product's note
 */
export function stacItem(o) {
  const { bbox, geometry } = lonLatFootprint(o.corners)
  const [name, version] = String(o.software).split(' ')
  const props = {
    'title': o.title,
    ...(o.description ? { description: o.description } : {}),
    // A Item needs a datetime, or null with a range: the photos' capture span, else the export.
    ...(o.captured
      ? o.captured[0] === o.captured[1]
        ? { datetime: iso(o.captured[0]) }
        : { datetime: null, start_datetime: iso(o.captured[0]), end_datetime: iso(o.captured[1]) }
      : { datetime: o.created }),
    'created': o.created,
    ...(Number.isFinite(o.gsd) ? { gsd: round(o.gsd, 4) } : {}),
    'proj:code': o.crs,
    ...(o.grid
      ? {
          'proj:shape': [o.grid.height, o.grid.width],
          'proj:transform': [o.grid.gsd, 0, o.grid.originX, 0, -o.grid.gsd, o.grid.originY],
          'proj:bbox': [
            o.grid.originX,
            o.grid.originY - o.grid.height * o.grid.gsd,
            o.grid.originX + o.grid.width * o.grid.gsd,
            o.grid.originY,
          ],
        }
      : {}),
    'processing:software': { [name]: version ?? '' },
    ...(o.kind === 'dem' && o.verticalDatum ? { 'websfm:vertical_datum': o.verticalDatum } : {}),
  }
  const asset = {
    href: o.asset.href,
    type: o.asset.type,
    title: o.title,
    roles: ['data'],
    ...(o.kind === 'dem' && o.band
      ? {
          'raster:bands': [
            {
              ...(o.band.nodata != null ? { nodata: o.band.nodata } : {}),
              ...(o.band.unit ? { unit: o.band.unit } : {}),
            },
          ],
        }
      : {}),
  }
  return {
    type: 'Feature',
    stac_version: STAC_VERSION,
    stac_extensions: [PROJECTION_EXT, PROCESSING_EXT, ...(asset['raster:bands'] ? [RASTER_EXT] : [])],
    id: o.id,
    bbox,
    geometry,
    properties: props,
    links: [],
    assets: { data: asset },
  }
}

/**
 * What a DEM or orthophoto export writes, as its STAC Item must describe it (the rules
 * of composables/exports/rasters.js): the grid, whether it was regridded, the nodata
 * value and the heights' datum.
 * @param {'dem'|'ortho'} kind
 * @param {object} d  the product record ({ cog, width, height, gsd, fullWidth?, … })
 * @param {object} s  the export's settings ({ format, outputCrs, cellSize, snapGrid,
 *   heightDatum, nodata })
 * @param {{ aligned: boolean }} o  whether the product's corner lies on whole cells
 *   (core/products/warp.js gridAligned), which decides if Snap regrids
 * @returns {{ regridded: boolean, width: number, height: number, gsd: number,
 *   nodata: number|string|null, verticalDatum: string|null }}
 */
export function exportedRaster(kind, d, s, { aligned }) {
  const tiff = s.format === 'cog' || s.format === 'geotiff'
  const regridded = !!s.outputCrs || s.cellSize > 0 || (kind === 'dem' && !!s.heightDatum) || (!!s.snapGrid && !aligned)
  // A stored COG (every orthophoto, a DEM past one plane) goes out as the full grid, and
  // a DEM's ASCII grid is written from it too; other formats are its overview.
  const full = !!d.cog && (tiff || (kind === 'dem' && s.format === 'asc'))
  return {
    regridded,
    width: full ? (d.fullWidth ?? d.width) : d.width,
    height: full ? (d.fullHeight ?? d.height) : d.height,
    gsd: full ? (d.fullGsd ?? d.gsd) : d.gsd,
    // A TIFF written from the stored COG or regridded marks nodata as NaN.
    nodata: kind !== 'dem' ? null : tiff && (regridded || d.cog) ? 'nan' : (s.nodata ?? null),
    verticalDatum: (kind === 'dem' && s.heightDatum) || d.verticalDatum || null,
  }
}
