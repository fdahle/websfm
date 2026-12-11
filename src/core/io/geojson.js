// GeoJSON import parsing (and the polygon-layer export, its inverse).
//
// A GeoJSON file can carry Point/MultiPoint features (which we import as Ground
// Control Points) or Polygon/MultiPolygon features (which we import as image
// footprints). This module classifies a file by geometry type and converts
// features into the raw shapes the GCP / footprint importers consume.
//
// Like gcp.js, this module is CRS-agnostic: it returns numbers in the file's own
// coordinates. The caller transforms them from the chosen source CRS into the
// project CRS. The GeoJSON `crs` member, when present, is only used to seed the
// source-CRS picker.

const POINT_TYPES = new Set(['Point', 'MultiPoint'])
const POLY_TYPES = new Set(['Polygon', 'MultiPolygon'])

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
// Returns { kind: 'points'|'polygons'|'mixed'|'empty', features, sourceCrs, propertyKeys, lines }.
export function parseGeoJson(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return { kind: 'empty', features: [], sourceCrs: 'EPSG:4326', propertyKeys: [], lines: 0 }
  }
  return classifyFeatures(featuresOf(data), readCrs(data) || 'EPSG:4326')
}

/**
 * Features of any vector file (GeoJSON, or a GeoPackage or Shapefile read by
 * core/io/vectorRead.js) classified by geometry: points go to the GCP import, polygons
 * to a polygon layer. `lines` counts the line features, which neither takes.
 * → { kind: 'points'|'polygons'|'mixed'|'empty', features, sourceCrs, propertyKeys, lines }
 */
export function classifyFeatures(all, sourceCrs) {
  const features = all.filter((f) => f?.geometry?.type)
  let hasPoints = false
  let hasPolys = false
  let lines = 0
  const keys = new Set()

  for (const f of features) {
    const t = f.geometry.type
    if (POINT_TYPES.has(t)) hasPoints = true
    else if (POLY_TYPES.has(t)) hasPolys = true
    else if (t === 'LineString' || t === 'MultiLineString') lines++
    for (const k of Object.keys(f.properties || {})) keys.add(k)
  }

  let kind = 'empty'
  if (hasPoints && hasPolys) kind = 'mixed'
  else if (hasPoints) kind = 'points'
  else if (hasPolys) kind = 'polygons'

  return { kind, features, sourceCrs, propertyKeys: [...keys], lines }
}

// Quick check used by the import router to decide whether a file is GeoJSON
// before fully parsing it.
export function looksLikeGeoJson(fileName, text) {
  if (/\.(geojson|json)$/i.test(fileName || '')) return true
  const head = text.slice(0, 2000)
  return /"type"\s*:\s*"(FeatureCollection|Feature|Point|MultiPoint|Polygon|MultiPolygon)"/.test(head)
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

function num(v) {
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

// A polygon layer (useFootprintsStore set) → a GeoJSON FeatureCollection, one
// Polygon feature per footprint (outer ring + holes, each ring closed), named by its
// image so a re-import links the polygons back up (geoJsonToFootprints reads `name`).
// A line layer (contours) writes LineStrings with their `elevation` and `index`, as
// the contour download does.
// Coordinates are the stored ones (the project CRS), named in the legacy `crs`
// member as the contour export does — the import reads it to seed its CRS picker.
// With `reproject` ([x, y] → [longitude, latitude]) they are WGS 84 instead, as
// RFC 7946 has them, with no `crs` member.
export function polygonSetToGeoJson(set, { crs = null, reproject = null } = {}) {
  const xy = reproject ?? ((c) => [c[0], c[1]])
  const close = (ring) => {
    const [a, b] = [ring[0], ring[ring.length - 1]]
    return a && b && (a[0] !== b[0] || a[1] !== b[1]) ? [...ring, [a[0], a[1]]] : ring
  }
  const lineFeatures = (set?.footprints ?? [])
    .filter((fp) => fp.lines?.length)
    .flatMap((fp) =>
      fp.lines.map((path) => ({
        type: 'Feature',
        properties: { elevation: fp.level ?? null, index: !!fp.index },
        geometry: { type: 'LineString', coordinates: path.map(xy) },
      })),
    )
  const polygonFeatures = (set?.footprints ?? [])
    .filter((fp) => fp.rings?.length)
    .map((fp) => ({
      type: 'Feature',
      properties: { name: fp.imageName ?? fp.name ?? null },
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
