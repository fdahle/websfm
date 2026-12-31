// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A polygon or line layer (useFootprintsStore set) → KML, for Google Earth and other
// globe viewers. KML is longitude/latitude on WGS 84 only, so the caller passes
// `toLonLat` ([x, y] in the project CRS → [lon, lat]). Polygons are named by their
// image, as the GeoJSON export names them; a contour line carries its elevation. Both
// lie on the ground (KML's default altitude mode): footprints have no height. A set
// digitized in the photos has one at every point: `toLonLat` gives it back with the
// position ([lon, lat, height above sea level]) and it is drawn there. One over the
// 180° meridian is cut there, its parts in one placemark.

import { cutGeometry } from './antimeridian.js'

const esc = (s) =>
  String(s ?? '').replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c],
  )

export function vectorSetToKml(set, { toLonLat }) {
  const heights = set?.source === 'digitized'
  const mode = heights ? '<altitudeMode>absolute</altitudeMode>' : ''
  const lonLat = (path) => path.map((c) => toLonLat(c.slice(0, heights ? 3 : 2)))
  const coords = (path) => path.map((c) => c.join(',')).join(' ')
  const ring = (r) => `<LinearRing><coordinates>${coords(r)}</coordinates></LinearRing>`
  const closed = (r) => {
    const [a, b] = [r[0], r[r.length - 1]]
    return a && b && a.some((v, i) => v !== b[i]) ? [...r, a] : r
  }
  const together = (parts) => (parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : parts[0])
  const placemarks = []
  for (const fp of set?.footprints ?? []) {
    if (fp.rings?.length) {
      const g = cutGeometry({ type: 'Polygon', coordinates: fp.rings.map((r) => lonLat(closed(r))) })
      const polygons = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(
        ([outer, ...holes]) =>
          `<Polygon>${mode}<outerBoundaryIs>${ring(outer)}</outerBoundaryIs>` +
          holes.map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join('') +
          `</Polygon>`,
      )
      placemarks.push(`<Placemark><name>${esc(fp.imageName ?? fp.name)}</name>${together(polygons)}</Placemark>`)
    }
    if (!fp.lines?.length) continue
    const name = fp.level != null ? `<name>${esc(fp.level)}</name>` : fp.name ? `<name>${esc(fp.name)}</name>` : ''
    const lines = (paths) => {
      const g = cutGeometry({ type: 'MultiLineString', coordinates: paths.map(lonLat) })
      const parts = g.type === 'LineString' ? [g.coordinates] : g.coordinates
      return together(parts.map((path) => `<LineString>${mode}<coordinates>${coords(path)}</coordinates></LineString>`))
    }
    // An imported line keeps its parts together, as GeoJSON's MultiLineString; contour
    // pieces are placemarks of their own, as the GeoJSON export writes them.
    if (set?.source === 'imported' && fp.lines.length > 1)
      placemarks.push(`<Placemark>${name}${lines(fp.lines)}</Placemark>`)
    else for (const path of fp.lines) placemarks.push(`<Placemark>${name}${lines([path])}</Placemark>`)
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
    `<name>${esc(set?.name)}</name>\n` +
    placemarks.join('\n') +
    '\n</Document></kml>\n'
  )
}
