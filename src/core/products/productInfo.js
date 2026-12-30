// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// What right-click ▸ Show information lists for a sidebar row: a cloud (sparse,
// dense, mesh), a raster product (DEM, orthophoto), a reference raster, a vector
// layer, a sensor, a control point or the matches. The record's own facts as
// label/value rows, each a message (core/i18n, area productInfo) the dialog shows in
// the user's language; a name the user gave stays as it is. Pure: the dialog passes
// the record and the little project context a row needs.

import { lasClassProse } from './cloudStyle.js'
import { isGeographic, linearCrsUnit } from '../crs.js'
import { scoped } from '../i18n/msg.js'

const P = scoped('productInfo')
const row = (id, value) => ({ id, label: P(`label.${id}`), value })
const num = (n) => (Number.isFinite(n) ? P('n', { n }) : null)
const created = (ts) => (ts ? P('date', { d: new Date(ts).getTime() }) : null)
const unitOf = (p) => (p?.unit && p.unit !== 'model' ? p.unit : P('modelUnits'))
const frameOf = (p) => (!p?.crs || p.crs === 'local' ? P('local') : p.crs)
// Rows with no value are left out: an older record lacks the newer fields.
const keep = (rows) => rows.filter((r) => r.value != null && r.value !== '')
const yesNo = (b) => P(b ? 'yes' : 'no')
// A number to `digits` significant digits, with a unit after a space (none when unit is '').
const sig = (v, digits, unit = '') => (Number.isFinite(v) ? P(`sig${digits}${unit ? 'u' : ''}`, { v, unit }) : null)

// The DEM and Orthophoto dialogs' own option labels, short.
const FILL = new Set(['idw', 'nearest', 'none'])
const BLEND = new Set(['mosaic', 'best', 'average'])
const SEAMLINE = new Set(['graphcut', 'nadir'])
const option = (table, group, id) => (id == null ? null : table.has(id) ? P(`${group}.${id}`) : String(id))
const onOff = (b) => (b == null ? null : P(b ? 'on' : 'off'))

const CLOUD_KINDS = new Set(['sparse', 'dense', 'mesh'])
const cloudKind = (kind) => (CLOUD_KINDS.has(kind) ? P(`kind.${kind}`) : String(kind))
const tagged = (what, tags) => {
  const list = tags.filter(Boolean).map((t) => P(`role.${t}`))
  return list.length ? P('tagged', { what, tags: list }) : what
}

/**
 * @param {object} cloud a clouds[] record
 * @param {{ isMain?: boolean, outdated?: string|null, imageCount?: number, summary?: object|null }} [ctx]
 *   `summary`: the last sparse run's record, passed for the main sparse cloud only;
 *   `outdated`: why it is outdated (the store's productStatus, rendered), or null.
 * @returns {{ title: string|object, rows: { id: string, label: object, value: string|object }[] }}
 */
export function cloudInfo(cloud, ctx = {}) {
  const rows = [
    row(
      'type',
      tagged(cloudKind(cloud.kind), [ctx.isMain && 'main', cloud.imported && 'imported', cloud.derived && 'derived']),
    ),
    row('outdated', ctx.outdated ? capitalised(ctx.outdated) : null),
  ]
  if (cloud.kind === 'sparse') rows.push(...sparseRows(cloud, ctx))
  else if (cloud.kind === 'dense') rows.push(...denseRows(cloud))
  else if (cloud.kind === 'mesh') rows.push(...meshRows(cloud))
  rows.push(row('created', created(cloud.createdAt)))
  return { title: cloud.name || cloudKind(cloud.kind), rows: keep(rows) }
}

const capitalised = (s) => s.charAt(0).toUpperCase() + s.slice(1)

function sparseRows(cloud, { imageCount, summary }) {
  const pts = cloud.points
  let tie = 0
  let obs = 0
  for (let i = 0; i < (pts?.length ?? 0); i++) {
    const v = pts.vcount[i]
    if (v > 0) {
      tie++
      obs += v
    }
  }
  const cams = cloud.cameras?.size ?? 0
  return [
    row('cameras', imageCount ? P('ofImages', { n: cams, total: imageCount }) : num(cams)),
    row('points', num(pts?.length ?? 0)),
    row('tiePoints', num(tie)),
    row('trackLength', tie ? P('views', { v: obs / tie }) : null),
    row('reprojection', Number.isFinite(summary?.postBaMedianPx) ? P('pxMedian', { v: summary.postBaMedianPx }) : null),
  ]
}

function denseRows(cloud) {
  const storage = cloud.lod && !cloud.pos ? (cloud.lod.format === 'copc' ? 'copc' : 'octree') : 'memory'
  const attrs = Object.keys(cloud.attributes ?? {})
  return [
    row('points', num(cloud.count ?? 0)),
    row('colours', yesNo(cloud.col || cloud.lod)),
    row('normals', yesNo(cloud.nrm)),
    row('attributes', attrs.length ? attrs.join(', ') : null),
    row('storage', P(`storage.${storage}`)),
  ]
}

function meshRows(cloud) {
  const s = cloud.meshSummary
  return [
    row('triangles', num(cloud.count ?? 0)),
    row('vertices', num(cloud.nVerts ?? 0)),
    row('texture', cloud.texture ? P('yes') : P('vertexColours')),
    row('source', s?.sourceName ?? null),
    row('octreeDepth', s?.depth != null ? num(s.depth) : null),
    row('trim', s?.trim ?? null),
    row('buildTime', s?.totalMs ? P('seconds', { v: s.totalMs / 1000 }) : null),
  ]
}

/**
 * @param {'dem'|'ortho'} kind
 * @param {object} p the product record (one of recon.rasterProducts)
 * @param {{ isMain?: boolean, outdated?: string|null }} [ctx] as for cloudInfo
 */
export function rasterInfo(kind, p, ctx = {}) {
  const unit = unitOf(p)
  const extent =
    p.gsd > 0 && p.width && p.height ? P('extent', { w: p.width * p.gsd, h: p.height * p.gsd, unit }) : null
  const type =
    kind === 'dem'
      ? p.points === 'ground'
        ? P('dem.ground')
        : p.points === 'classes'
          ? P('dem.classes', { classes: (p.classes ?? []).map(lasClassProse) })
          : P('dem.surface')
      : P('ortho')
  const rows = [
    row('type', ctx.isMain ? P('main', { what: type }) : type),
    row('outdated', ctx.outdated ? capitalised(ctx.outdated) : null),
    row('frame', frameOf(p)),
    row('size', p.width && p.height ? P('sizePx', { w: p.width, h: p.height }) : null),
    row('gsd', p.gsd > 0 ? P('gsd', { v: p.gsd, unit }) : null),
    row('extent', extent),
  ]
  if (kind === 'dem') {
    rows.push(
      row('source', p.source?.name ? P('sourceKind', { name: p.source.name, kind: String(p.source.kind) }) : null),
      row(
        'elevation',
        Number.isFinite(p.zMin) && Number.isFinite(p.zMax) ? P('rangeU', { a: p.zMin, b: p.zMax, unit }) : null,
      ),
      row('verticalDatum', p.verticalDatum ?? null),
      row('gapFill', option(FILL, 'fill', p.fillMethod)),
    )
  } else {
    const cells = p.width * p.height
    rows.push(
      row('surface', p.surface ?? null),
      row('coverage', p.covered != null && cells ? P('percent', { p: p.covered / cells }) : null),
    )
    const blend = p.method?.blend ?? p.blend ?? null
    rows.push(
      row('blend', option(BLEND, 'blend', blend)),
      // Seams and gains are the mosaic's alone.
      ...(blend === 'mosaic'
        ? [
            row('seamlines', option(SEAMLINE, 'seamline', p.method?.seamline)),
            row('colourBalance', onOff(p.method?.colourBalance)),
          ]
        : []),
    )
  }
  rows.push(row('created', created(p.createdAt)))
  return { title: p.name || (kind === 'dem' ? 'DEM' : P('ortho')), rows: keep(rows) }
}

// ── The other sidebar rows: reference rasters, vector layers, sensors, points, matches ──

const unitOfCrs = (crs) => (!crs ? null : isGeographic(crs) ? '°' : linearCrsUnit(crs))

/**
 * An imported (or fetched) reference raster: a useExternalStore record.
 * @param {object} r
 */
export function referenceRasterInfo(r) {
  const unit = unitOfCrs(r.crs)
  const gsd = Math.abs(r.geoTransform?.scaleX)
  const w = r.window
  const bits = r.bitsPerSample ? [r.bitsPerSample].flat()[0] : null
  const rows = [
    row('type', P(r.kind === 'dem' ? 'refType.dem' : 'refType.ortho')),
    row('source', P(r.origin === 'sentinel2' ? 'origin.sentinel2' : 'origin.file')),
    row('crs', r.crs ? (r.crsUnresolved ? P('crsUnresolved', { crs: r.crs }) : r.crs) : P('unknown')),
    row('size', r.width && r.height ? P('sizePx', { w: r.width, h: r.height }) : null),
    row('window', w ? P('window', { w: w.fullWidth, h: w.fullHeight }) : null),
    row('gsd', gsd > 0 ? P('perPx', { v: sig(gsd, 3, unit) }) : null),
    row(
      'extent',
      gsd > 0 && r.width && r.height
        ? P('by', { a: sig(r.width * gsd, 4, unit), b: sig(r.height * gsd, 4, unit) })
        : null,
    ),
    row('bands', r.bands ? P('bands', { n: r.bands, bits: bits ? String(bits) : 'none' }) : null),
    row('sigmaH', sig(r.horizontalAccuracy, 3, 'm')),
  ]
  if (r.kind === 'dem')
    rows.push(
      row(
        'elevation',
        Number.isFinite(r.zMin) && Number.isFinite(r.zMax) ? P('range', { a: r.zMin, b: r.zMax }) : null,
      ),
      row('verticalDatum', r.verticalDatum && r.verticalDatum !== 'unknown' ? r.verticalDatum : P('unknown')),
      row('sigmaV', sig(r.verticalAccuracy, 3)),
      row('verticalOffset', r.vOffset ? num(r.vOffset) : null),
    )
  rows.push(row('imported', created(r.importedAt)))
  return { title: r.name || P('title.reference'), rows: keep(rows) }
}

/**
 * A vector layer (useFootprintsStore set): an imported polygon file or contour lines.
 * @param {object} set
 * @param {{ crs?: string|null }} [ctx] `crs`: the project CRS, which the layer is stored in.
 */
export function vectorSetInfo(set, ctx = {}) {
  const lines = set.kind === 'lines'
  const features = set.footprints ?? []
  let vertices = 0
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const f of features)
    for (const path of (lines ? f.lines : f.rings) ?? [])
      for (const [x, y] of path) {
        vertices++
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  const unit = unitOfCrs(ctx.crs)
  const levels = lines ? features.map((f) => f.level).filter(Number.isFinite) : []
  const sorted = [...new Set(levels)].sort((a, b) => a - b)
  const linked = features.filter((f) => f.imageId).length
  const source =
    set.source === 'imported' ? 'imported' : set.source === 'drawn' ? 'drawn' : lines ? 'contours' : 'computed'
  const rows = [
    row('type', P(lines ? 'vector.lines' : 'vector.polygons')),
    row('source', P(`vector.${source}`)),
    row(lines ? 'lines' : 'polygons', num(features.length)),
    row('vertices', num(vertices)),
    row('linkedImages', lines ? null : P('of', { a: linked, b: features.length })),
    row(
      'levels',
      sorted.length ? P('levels', { min: sorted[0], max: sorted[sorted.length - 1], n: sorted.length }) : null,
    ),
    row('extent', vertices > 1 ? P('by', { a: sig(x1 - x0, 4, unit), b: sig(y1 - y0, 4, unit) }) : null),
    row('crs', ctx.crs ?? null),
    row('importedIn', set.sourceCrs && set.sourceCrs !== ctx.crs ? set.sourceCrs : null),
    row('created', created(set.createdAt)),
  ]
  return { title: set.name || P(lines ? 'vector.lines' : 'vector.polygons'), rows: keep(rows) }
}

/**
 * A sensor (camera model) record of useSensorsStore.
 * @param {object} s
 * @param {{ imageCount?: number, incomplete?: boolean, lens?: string|null }} [ctx]
 *   `lens`: the lens model's label when it changes anything (SensorsSection's lensLabel).
 */
export function sensorInfo(s, ctx = {}) {
  const coeffs = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'p1', 'p2', 'b1', 'b2']
    .filter((k) => Number.isFinite(s[k]) && s[k] !== 0)
    .map((k) => `${k} ${s[k].toPrecision(3)}`)
  const rows = [
    row('sensorSource', P(s.source === 'exif' ? 'sensorSource.exif' : 'sensorSource.imported')),
    row('images', ctx.imageCount != null ? num(ctx.imageCount) : null),
    row('dimensions', s.width && s.height ? P('sizePx', { w: s.width, h: s.height }) : null),
    row('focal', Number.isFinite(s.focal) ? P('focal', { v: s.focal, unit: s.focalUnit || 'px' }) : P('notSet')),
    row('principal', Number.isFinite(s.cx) ? P('principal', { x: s.cx, y: s.cy }) : null),
    row('pixelSize', Number.isFinite(s.pixelSize) && s.pixelSize > 0 ? P('micron', { v: s.pixelSize }) : null),
    row('lens', ctx.lens ?? P('pinhole')),
    row('coefficients', coeffs.length ? coeffs.join(', ') : null),
    row('calibration', ctx.incomplete ? P('incomplete') : null),
  ]
  return { title: s.label || P('title.sensor'), rows: keep(rows) }
}

const ROLES = new Set(['control', 'check', 'marker'])

/**
 * A control point, checkpoint or marker (useGcpsStore record).
 * @param {object} g
 * @param {{ crs?: string|null, report?: object|null }} [ctx]
 *   `report`: its row of the GCP accuracy report (dx, dy, dz, dTotal, observations), or null.
 */
export function gcpInfo(g, ctx = {}) {
  const marker = g.role === 'marker'
  const unit = unitOfCrs(ctx.crs) ?? ''
  // Coordinates as they are typed and copied: a dot, no grouping, in every language.
  const coord = (v) => (Number.isFinite(v) ? (Math.abs(v) >= 1000 ? v.toFixed(2) : v.toFixed(6)) : null)
  const rep = ctx.report
  const reproj = (rep?.observations ?? []).map((o) => o.reprojPx).filter(Number.isFinite)
  const marks = g.observations?.length ?? 0
  const sx = g.accuracyX
  const sy = g.accuracyY
  const role = P(`gcpRole.${ROLES.has(g.role) ? g.role : 'control'}`)
  const triple = (vs) => vs.map((v) => (Number.isFinite(v) ? v.toPrecision(3) : '—')).join(' / ')
  const rows = [
    row('type', g.enabled === false ? P('disabled', { what: role }) : role),
    row('x', marker ? null : coord(g.x)),
    row('y', marker ? null : coord(g.y)),
    row('z', marker ? null : (coord(g.z) ?? P('none'))),
    row('crs', marker ? null : (ctx.crs ?? null)),
    row(
      'sigmaXYZ',
      !marker && [sx, sy, g.accuracyZ].some(Number.isFinite) ? `${triple([sx, sy, g.accuracyZ])} ${unit}` : null,
    ),
    row('markedImages', P('marked', { n: marks, few: marks < 2 ? 'yes' : 'no' })),
    row('residual', !marker && Number.isFinite(rep?.dTotal) ? sig(rep.dTotal, 3, unit) : null),
    row(
      'residualXYZ',
      !marker && [rep?.dx, rep?.dy, rep?.dz].every(Number.isFinite) ? triple([rep.dx, rep.dy, rep.dz]) : null,
    ),
    row('reprojection', reproj.length ? P('pxMean', { v: reproj.reduce((a, b) => a + b, 0) / reproj.length }) : null),
    row('triangulated', rep ? (rep.sfm ? P('yes') : P('notTriangulated')) : null),
  ]
  return { title: g.name || P('title.point'), rows: keep(rows) }
}

/**
 * The project's pairwise matches.
 * @param {Map<string, object>} matchStore pair id → { status, inlierCount, enabled, weak }
 * @param {object} stats core/eval/usedMatches.js matchPairStats
 * @param {{ imageCount?: number }} [ctx]
 */
export function matchesInfo(matchStore, stats, ctx = {}) {
  const inliers = []
  const linked = new Set()
  for (const [pid, e] of matchStore) {
    if (e.status !== 'done' || !(e.inlierCount > 0) || e.enabled === false || e.weak) continue
    inliers.push(e.inlierCount)
    for (const uuid of pid.split('--')) linked.add(uuid)
  }
  inliers.sort((a, b) => a - b)
  const total = inliers.reduce((a, b) => a + b, 0)
  const rows = [
    row('pairsTried', num(stats.total)),
    row('verifiedPairs', num(stats.verified)),
    row('usedInModel', stats.used != null ? num(stats.used) : null),
    row('weak', stats.weak ? num(stats.weak) : null),
    row('excluded', stats.excluded ? num(stats.excluded) : null),
    row('failed', stats.error ? num(stats.error) : null),
    row('running', stats.running ? num(stats.running) : null),
    row('inlierMatches', total ? num(total) : null),
    row('medianPerPair', inliers.length ? num(inliers[inliers.length >> 1]) : null),
    row('imagesInPair', ctx.imageCount ? P('ofImages', { n: linked.size, total: ctx.imageCount }) : null),
  ]
  return { title: P('title.matches'), rows: keep(rows) }
}
