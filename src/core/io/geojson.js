// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// GeoJSON import parsing (and the polygon-layer export, its inverse).
//
// A GeoJSON file can carry Point/MultiPoint features (which we import as Ground
// Control Points), Polygon/MultiPolygon features (a polygon layer, linked to images
// by name when it holds footprints) and LineString/MultiLineString features (a line
// layer). This module classifies a file by geometry type and converts features into
// the raw shapes the GCP and layer importers consume.
//
// Like gcp.js, this module is CRS-agnostic: it returns numbers in the file's own
// coordinates. The caller transforms them from the chosen source CRS into the
// project CRS. The GeoJSON `crs` member, when present, is only used to seed the
// source-CRS picker.

const POINT_TYPES = new Set(['Point', 'MultiPoint'])
const POLY_TYPES = new Set(['Polygon', 'MultiPolygon'])
const LINE_TYPES = new Set(['LineString', 'MultiLineString'])

// Property keys we prefer when guessing the name / image-name field.
const NAME_KEYS = ['name', 'id', 'image', 'img', 'photo', 'file', 'filename', 'label', 'title']

// Normalize a GeoJSON `crs` member to an "EPSG:xxxx" code, or null.
// Handles `urn:ogc:def:crs:EPSG::32632`, `EPSG:32632`, and bare numbers.
function readCrs(geojson) {
  const name = geojson?.crs?.properties?.name
  if (typeof name !== 'string') return null
  const m = /epsg:*:?(\d+)/i.exec(name) || /^(\d+)$/.exec(name)
  return m ? `EPSG:${m[1]}` : null
}

function featuresOf(geojson) {
  if (!geojson) return []
  if (geojson.type === 'FeatureCollection') return geojson.features || []
  if (geojson.type === 'Feature') return [geojson]
  // A bare geometry — wrap it as a feature with no properties.
  if (geojson.type && geojson.coordinates) return [{ type: 'Feature', geometry: geojson, properties: {} }]
  return []
}

// Parse + classify a GeoJSON file.
// Returns classifyFeatures' result.
export function parseGeoJson(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return classifyFeatures([], 'EPSG:4326')
  }
  return classifyFeatures(featuresOf(data), readCrs(data) || 'EPSG:4326')
}

/**
 * Features of any vector file (GeoJSON, or a GeoPackage or Shapefile read by
 * core/io/vectorRead.js) classified by geometry: points go to the GCP import, polygons
 * and lines to the layer import (a polygon layer, a line layer). `kind` names the one
 * geometry the file holds, or 'mixed' for more than one.
 * → { kind: 'points'|'polygons'|'lines'|'mixed'|'empty', hasPoints, hasPolygons,
 *     hasLines, features, sourceCrs, propertyKeys }
 */
export function classifyFeatures(all, sourceCrs) {
  const features = all.filter((f) => f?.geometry?.type)
  let hasPoints = false
  let hasPolygons = false
  let hasLines = false
  const keys = new Set()

  for (const f of features) {
    const t = f.geometry.type
    if (POINT_TYPES.has(t)) hasPoints = true
    else if (POLY_TYPES.has(t)) hasPolygons = true
    else if (LINE_TYPES.has(t)) hasLines = true
    for (const k of Object.keys(f.properties || {})) keys.add(k)
  }

  const held = [hasPoints && 'points', hasPolygons && 'polygons', hasLines && 'lines'].filter(Boolean)
  const kind = held.length > 1 ? 'mixed' : (held[0] ?? 'empty')
  return { kind, hasPoints, hasPolygons, hasLines, features, sourceCrs, propertyKeys: [...keys] }
}

// Quick check used by the import router to decide whether a file is GeoJSON
// before fully parsing it.
export function looksLikeGeoJson(fileName, text) {
  if (/\.(geojson|json)$/i.test(fileName || '')) return true
  const head = text.slice(0, 2000)
  return /"type"\s*:\s*"(FeatureCollection|Feature|Point|MultiPoint|Polygon|MultiPolygon|LineString|MultiLineString)"/.test(
    head,
  )
}

// Pick the best name property from the available keys (case-insensitive).
export function guessNameKey(propertyKeys) {
  const lc = propertyKeys.map((k) => k.toLowerCase())
  for (const want of NAME_KEYS) {
    const i = lc.indexOf(want)
    if (i !== -1) return propertyKeys[i]
  }
  return propertyKeys[0] || null
}

function nameFrom(props, nameKey, fallback) {
  const v = nameKey != null ? props?.[nameKey] : null
  return v != null && v !== '' ? String(v) : fallback
}

// A finite number, or null: null, '' and booleans are no value (Number() reads them as 0 or 1).
function num(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function propertyCI(props, aliases) {
  const entries = Object.entries(props || {})
  const found = entries.find(([key]) => aliases.includes(key.toLowerCase().replace(/[\s_-]+/g, '')))
  return found?.[1]
}

// Convert Point/MultiPoint features into raw GCPs (file's own coordinates).
// Shape matches what useGcpsStore.addGcps consumes: { name, x, y, z, observations }.
export function geoJsonToGcps(features, nameKey) {
  const gcps = []
  let i = 0
  for (const f of features) {
    const t = f.geometry?.type
    if (!POINT_TYPES.has(t)) continue
    const coords = t === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const c of coords) {
      const x = num(c?.[0])
      const y = num(c?.[1])
      if (x == null || y == null) continue
      i++
      gcps.push({
        name: nameFrom(f.properties, nameKey, `GCP ${i}`),
        x,
        y,
        z: num(c?.[2]),
        accuracyX: num(propertyCI(f.properties, ['accuracyx', 'accx', 'sigmax', 'stdx'])),
        accuracyY: num(propertyCI(f.properties, ['accuracyy', 'accy', 'sigmay', 'stdy'])),
        accuracyZ: num(propertyCI(f.properties, ['accuracyz', 'accz', 'sigmaz', 'stdz'])),
        correlationXY: num(propertyCI(f.properties, ['correlationxy', 'corrxy', 'rhoxy'])),
        correlationXZ: num(propertyCI(f.properties, ['correlationxz', 'corrxz', 'rhoxz'])),
        correlationYZ: num(propertyCI(f.properties, ['correlationyz', 'corryz', 'rhoyz'])),
        observations: [],
      })
    }
  }
  return gcps
}

// Convert Polygon/MultiPolygon features into raw footprints (file's own coords).
// Shape: { name, imageName, rings: [[ [x,y], ... ], ...] } — one entry per polygon,
// rings = outer ring followed by any holes. MultiPolygon yields one entry per part.
export function geoJsonToFootprints(features, nameKey) {
  const footprints = []
  let i = 0
  for (const f of features) {
    const t = f.geometry?.type
    if (!POLY_TYPES.has(t)) continue
    const polys = t === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const poly of polys) {
      const rings = (poly || [])
        .map((ring) => ring.map((c) => [num(c?.[0]), num(c?.[1])]).filter((c) => c[0] != null && c[1] != null))
        .filter((ring) => ring.length >= 3)
      if (!rings.length) continue
      i++
      const name = nameFrom(f.properties, nameKey, `Footprint ${i}`)
      footprints.push({ name, imageName: name, rings })
    }
  }
  return footprints
}

// Property names a line's height goes by (contours from GDAL, QGIS, ArcGIS), compared
// as propertyCI compares them.
const LEVEL_KEYS = ['elevation', 'elev', 'level', 'height', 'contour', 'z', 'hoehe', 'höhe']

// Convert LineString/MultiLineString features into raw lines (file's own coords).
// Shape: { name, level, paths: [[ [x,y], ... ], ...] }, one entry per feature (a
// MultiLineString keeps its parts together). `level` is the feature's height: a
// height property, else the Z all its vertices share (a 3D contour), else null. A
// shared Z of 0 is no height: tools that write 2D lines as 3D fill Z with 0.
export function geoJsonToLines(features, nameKey) {
  const lines = []
  let i = 0
  for (const f of features) {
    const t = f.geometry?.type
    if (!LINE_TYPES.has(t)) continue
    const parts = t === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates
    const zs = new Set()
    const paths = (parts || [])
      .map((part) =>
        (part || []).flatMap((c) => {
          const x = num(c?.[0]),
            y = num(c?.[1])
          if (x == null || y == null) return []
          zs.add(num(c?.[2]))
          return [[x, y]]
        }),
      )
      .filter((path) => path.length >= 2)
    if (!paths.length) continue
    i++
    const [z] = zs.size === 1 && !zs.has(0) ? [...zs] : [null]
    lines.push({
      name: nameFrom(f.properties, nameKey, `Line ${i}`),
      level: num(propertyCI(f.properties, LEVEL_KEYS)) ?? z,
      paths,
    })
  }
  return lines
}

// A polygon layer (useFootprintsStore set) → a GeoJSON FeatureCollection, one
// Polygon feature per footprint (outer ring + holes, each ring closed), named by its
// image so a re-import links the polygons back up (geoJsonToFootprints reads `name`).
// A line layer writes contours as LineStrings, one per piece, with their `elevation` and
// `index`, as the contour download does; imported lines as they came, one feature each
// (a MultiLineString when it has several parts), with their `name` and `elevation`.
// Coordinates are the stored ones (the project CRS), named in the legacy `crs`
// member as the contour export does — the import reads it to seed its CRS picker.
// With `reproject` ([x, y] → [longitude, latitude]) they are WGS 84 instead, as
// RFC 7946 has them, with no `crs` member.
// Lines and polygons digitized in the photos (core/sfm/digitize3d.js digitizedSet) keep the
// height of every point, and how well they are measured (`measured`) as properties.
export function polygonSetToGeoJson(set, { crs = null, reproject = null } = {}) {
  const digitized = set?.source === 'digitized'
  const xy = reproject ?? ((c) => c.slice(0, digitized ? 3 : 2))
  const close = (ring) => {
    const [a, b] = [ring[0], ring[ring.length - 1]]
    return a && b && a.some((v, i) => v !== b[i]) ? [...ring, [...a]] : ring
  }
  const whole = set?.source === 'imported' || digitized // one feature each, named
  const lineFeatures = (set?.footprints ?? [])
    .filter((fp) => fp.lines?.length)
    .flatMap((fp) =>
      whole
        ? [
            {
              type: 'Feature',
              properties: digitized
                ? { name: fp.name ?? null, ...fp.measured }
                : { name: fp.name ?? null, elevation: fp.level ?? null },
              geometry:
                fp.lines.length === 1
                  ? { type: 'LineString', coordinates: fp.lines[0].map(xy) }
                  : { type: 'MultiLineString', coordinates: fp.lines.map((path) => path.map(xy)) },
            },
          ]
        : fp.lines.map((path) => ({
            type: 'Feature',
            properties: { elevation: fp.level ?? null, index: !!fp.index },
            geometry: { type: 'LineString', coordinates: path.map(xy) },
          })),
    )
  const polygonFeatures = (set?.footprints ?? [])
    .filter((fp) => fp.rings?.length)
    .map((fp) => ({
      type: 'Feature',
      properties: { name: fp.imageName ?? fp.name ?? null, ...fp.measured },
      geometry: { type: 'Polygon', coordinates: fp.rings.map((ring) => close(ring.map(xy))) },
    }))
  const fc = { type: 'FeatureCollection', name: set?.name ?? null, features: [...polygonFeatures, ...lineFeatures] }
  if (!reproject && crs && /^EPSG:\d+$/i.test(crs)) fc.crs = { type: 'name', properties: { name: crs.toUpperCase() } }
  return fc
}

// Camera poses (usePosesStore records, or core/sfm/cameraEstimated.js estimatedPose
// with an `imageName`) → one Point feature per camera, named by its image, with its
// angles and accuracies as properties when `orientation` / `accuracy` keep them.
// In `crs` the point is [X, Y, Z]; with `reproject` ([x, y] → [lon, lat], RFC 7946)
// it is [lon, lat] and the height stays a property, since it is in the project's
// vertical datum, not above the WGS 84 ellipsoid.
export function posesToGeoJson(poses, { crs = null, reproject = null, orientation = true, accuracy = true } = {}) {
  const features = poses.map((p) => {
    const props = { name: p.imageName ?? null }
    if (reproject) props.Z = p.z ?? null
    if (orientation) Object.assign(props, { omega: p.omega ?? null, phi: p.phi ?? null, kappa: p.kappa ?? null })
    if (accuracy) {
      Object.assign(props, {
        accuracy_x: p.accuracyX ?? p.accXYZ ?? null,
        accuracy_y: p.accuracyY ?? p.accXYZ ?? null,
        accuracy_z: p.accuracyZ ?? p.accXYZ ?? null,
      })
      if (orientation)
        Object.assign(props, {
          accuracy_omega: p.accuracyOmega ?? p.accAngle ?? null,
          accuracy_phi: p.accuracyPhi ?? p.accAngle ?? null,
          accuracy_kappa: p.accuracyKappa ?? p.accAngle ?? null,
        })
    }
    const coordinates = reproject ? reproject([p.x, p.y]) : [p.x, p.y, p.z]
    return { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates } }
  })
  const fc = { type: 'FeatureCollection', name: 'camera poses', features }
  if (!reproject && crs && /^EPSG:\d+$/i.test(crs)) fc.crs = { type: 'name', properties: { name: crs.toUpperCase() } }
  return fc
}
