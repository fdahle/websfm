// A STAC Item (SpatioTemporal Asset Catalog, stacspec.org, version 1.0.0) for an
// exported DEM or orthophoto: a small JSON file beside the raster that catalogues,
// data portals and QGIS's STAC browser read for its footprint, CRS, grid, capture
// dates, resolution and the software that made it. Pure: plain data in, an object out.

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
  const lons = o.corners.map((c) => c[0]),
    lats = o.corners.map((c) => c[1])
  const bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].map((v) => round(v, 7))
  const ring = [...o.corners, o.corners[0]].map(([x, y]) => [round(x, 7), round(y, 7)])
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
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: props,
    links: [],
    assets: { data: asset },
  }
}
