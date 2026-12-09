import { toRaw } from 'vue'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useSensorsStore } from '../stores/useSensorsStore.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { usePosesStore } from '../stores/usePosesStore.js'
import { findReferenceMatches, alignTerrain } from '../workers/computeClient.js'
import {
  referenceGcpCandidates,
  referencePick,
  orthoFrame,
  trackObservations,
  blockExtentOf,
  coverageGaps,
  coverageWarning,
} from '../core/sfm/referenceGcps.js'
import { FIND_GCPS_TUNING } from '../core/tuning.js'
import { pluralize } from '../core/textFormat.js'
import { terrainInitial, terrainCandidates } from '../core/sfm/terrainControl.js'
import { fitSimilarity2d } from '../core/sfm/referenceLook.js'
import { cameraCenter } from '../core/sfm/geometry.js'
import { learnedDetector } from '../core/features/learnedDetectors.js'
import { isModelCached } from '../utils/modelCache.js'
import { modelUrl } from '../core/models/registry.js'
import { useModelsStore } from '../stores/useModelsStore.js'
import { FIND_GCPS_DEFAULTS } from '../core/defaults.user.js'
import { polygonAreaTest } from '../core/products/vectorLayers.js'
import {
  gpsSearchOutline,
  searchRegion,
  footprintSearchPoints,
  searchAreaSource,
  polygonSetPoints,
} from '../core/sfm/referenceMatch.js'
import { worldToPixel } from '../core/io/rasterSample.js'
import { exifLonLat, hasExifGps } from '../core/io/gpsTag.js'
import { makePinholeToMark, makeFrameModelResolver } from '../core/sfm/displayFrame.js'
import { ensureProjection, transform, isGeographic, metresToCrsUnits } from '../core/crs.js'

// Reconstruct ▸ Find GCPs: candidate controls from matching the current orthophoto
// to a georeferenced reference raster (core/sfm/referenceMatch.js, referenceGcps.js).
// The dialog (FindGcpsModal.vue) reviews them; the bench runs the same search.

// The polygon layers that can mark stable ground: every vector set but lines.
export function stableAreaLayers() {
  return useFootprintsStore().sets.filter((s) => s.kind !== 'lines')
}

// What the search area would be now (core/sfm/referenceMatch.js searchAreaSource),
// with the counts behind it, for the dialog and for the search itself.
// → { source: 'manual' | 'ortho' | 'footprints' | 'gps' | null, set, footprintImages,
//     gpsImages, poses (enabled poses with a position, which footprints can be computed from) }
export function searchAreaPlan(searchSetId = null) {
  const recon = useReconstructionStore(),
    images = useImagesStore(),
    projects = useProjectsStore(),
    footprints = useFootprintsStore(),
    poses = usePosesStore()
  const ortho = recon.ortho,
    cloud = recon.mainSparseCloud
  const set = searchSetId ? (stableAreaLayers().find((s) => s.id === searchSetId) ?? null) : null
  const registered = cloud ? images.images.filter((im) => cloud.cameras.get(im.uuid)) : []
  const ids = new Set(registered.map((im) => im.id))
  const withFootprint = new Set()
  for (const fs of footprints.sets)
    if (fs.kind !== 'lines')
      for (const fp of fs.footprints || [])
        if (ids.has(fp.imageId) && fp.rings?.[0]?.length) withFootprint.add(fp.imageId)
  const gps = registered.filter((im) => hasExifGps(im.meta))
  const crs = projects.currentCrs
  const counts = {
    footprintImages: withFootprint.size,
    gpsImages: gps.length,
    poses: poses.poses.filter((p) => p.enabled !== false && p.x != null && p.y != null).length,
  }
  const source = searchAreaSource({
    manual: !!set && polygonSetPoints(set).length >= 3,
    orthoGeoreferenced: !!(ortho?.crs && ortho.crs !== 'local'),
    hasCrs: !!(crs && crs !== 'local'),
    ...counts,
  })
  return { source, set, ...counts, registered, gps }
}

// The search area's outline as searchAreaPlan says, in world coordinates:
// → { points, crs, source, kind, name } (source words it for the log; kind is
// searchAreaPlan's source, name the polygon layer's), or null (no area known).
// Throws when the chosen polygon layer is in a project without a CRS: its
// coordinates say nothing about where on the ground it lies.
export async function searchAreaPoints(searchSetId = null) {
  const crs = useProjectsStore().currentCrs,
    ortho = useReconstructionStore().ortho
  const plan = searchAreaPlan(searchSetId)
  let out = null
  switch (plan.source) {
    case 'manual':
      if (!crs || crs === 'local')
        throw new Error(
          `The polygons of "${plan.set.name}" are in local coordinates, which do not say where on the ground ` +
            'they lie. Set the project CRS first, or choose Auto as the search area.',
        )
      out = { points: polygonSetPoints(plan.set), crs, source: `the polygons of "${plan.set.name}"` }
      break
    case 'ortho': {
      const x1 = ortho.originX + ortho.width * ortho.gsd,
        y1 = ortho.originY - ortho.height * ortho.gsd
      const points = [
        [ortho.originX, ortho.originY],
        [x1, ortho.originY],
        [x1, y1],
        [ortho.originX, y1],
      ]
      out = { points, crs: ortho.crs, source: 'the georeferenced orthophoto' }
      break
    }
    case 'footprints':
      out = {
        points: footprintSearchPoints(useFootprintsStore().sets, new Set(plan.registered.map((im) => im.id))),
        crs,
        source: "the photos' footprints",
      }
      break
    case 'gps':
      out = {
        points: gpsSearchOutline(plan.gps.map((im) => exifLonLat(im.meta))),
        crs: 'EPSG:4326',
        source: "the photos' GPS positions",
      }
  }
  if (!out) return null
  await ensureProjection(out.crs)
  return { ...out, kind: plan.source, name: plan.set?.name ?? '' }
}

// Where in the reference to look, in reference pixels: → { region, source } (region
// null: the whole reference).
async function searchArea(refRaster, searchSetId) {
  const area = await searchAreaPoints(searchSetId)
  if (!area) return { region: null, source: null }
  const pixels = area.points
    .map((p) => transform(p, area.crs, refRaster.crs))
    .map(([x, y]) => {
      const px = worldToPixel(refRaster, x, y)
      return [px.col, px.row]
    })
  return { region: searchRegion(pixels, refRaster.width, refRaster.height), source: area.source }
}

// A camera counts as vertical within this angle of straight down: its footprint's
// centre is then where it stands. An oblique's footprint lies kilometres off.
const VERTICAL_DEG = 20

/**
 * A similarity from orthophoto native px to reference native px, for the learned
 * coarse look: { a, b, tx, ty, scale, rotationDeg, rms, used, source } or null.
 * A georeferenced orthophoto gives it exactly; otherwise the registered cameras' GPS
 * positions, else the footprint centres of the near-vertical photos, are paired
 * with their camera centres in the orthophoto.
 */
async function orthoPrior(ortho, cloud, refRaster) {
  const toRef = async (pts, crs) => {
    await ensureProjection(crs)
    return pts.map((p) => {
      const [x, y] = transform(p, crs, refRaster.crs)
      const px = worldToPixel(refRaster, x, y)
      return px ? [px.col, px.row] : [NaN, NaN]
    })
  }
  const fit = (pairs, source) => {
    const m = fitSimilarity2d(pairs)
    return m && m.scale > 0 ? { ...m, source } : null
  }
  if (ortho.crs && ortho.crs !== 'local') {
    const grid = []
    for (const u of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) grid.push([u * ortho.width, v * ortho.height])
    const world = grid.map(([u, v]) => [ortho.originX + u * ortho.gsd, ortho.originY - v * ortho.gsd])
    const q = await toRef(world, ortho.crs)
    return fit(
      grid.map((p, i) => ({ p, q: q[i] })),
      'the georeferenced orthophoto',
    )
  }
  let frame
  try {
    frame = orthoFrame(ortho)
  } catch {
    return null
  }
  const imagesStore = useImagesStore()
  const registered = imagesStore.images.filter((im) => cloud.cameras.get(im.uuid))
  const orthoPx = (cam) => {
    const [x, y] = frame.fromSfm(cameraCenter(cam))
    return [(x - ortho.originX) / ortho.gsd, (ortho.originY - y) / ortho.gsd]
  }
  const withGps = registered.filter((im) => hasExifGps(im.meta))
  if (withGps.length >= 3) {
    const q = await toRef(
      withGps.map((im) => exifLonLat(im.meta)),
      'EPSG:4326',
    )
    const m = fit(
      withGps.map((im, i) => ({ p: orthoPx(cloud.cameras.get(im.uuid)), q: q[i] })),
      "the photos' GPS positions",
    )
    if (m) return m
  }
  const crs = useProjectsStore().currentCrs
  if (!crs || crs === 'local') return null
  const centre = new Map()
  for (const set of useFootprintsStore().sets) {
    if (set.kind === 'lines') continue
    for (const fp of set.footprints || []) {
      const ring = (fp.rings?.[0] || []).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
      const open =
        ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring
      if (fp.imageId == null || open.length < 3 || centre.has(fp.imageId)) continue
      centre.set(fp.imageId, [
        open.reduce((s, p) => s + p[0], 0) / open.length,
        open.reduce((s, p) => s + p[1], 0) / open.length,
      ])
    }
  }
  const cos = Math.cos((VERTICAL_DEG * Math.PI) / 180)
  const vertical = registered.filter((im) => {
    const cam = cloud.cameras.get(im.uuid)
    if (!centre.has(im.id)) return false
    const c = cameraCenter(cam),
      d = cam.R[2]
    const a = frame.fromSfm(c),
      b = frame.fromSfm([c[0] + d[0], c[1] + d[1], c[2] + d[2]])
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    return -v[2] / Math.hypot(...v) >= cos
  })
  if (vertical.length < 3) return null
  const q = await toRef(
    vertical.map((im) => centre.get(im.id)),
    crs,
  )
  return fit(
    vertical.map((im, i) => ({ p: orthoPx(cloud.cameras.get(im.uuid)), q: q[i] })),
    'the vertical photos’ footprints',
  )
}

// The coarse matcher: 'auto' is SuperPoint when its (user-supplied) weights are
// installed, else DISK, which websfm ships. Learned weights are fetched with consent.
async function resolveMatcher(matcher) {
  if (matcher === 'terrain') return 'terrain'
  let id = matcher
  if (id === 'auto') id = (await isModelCached(modelUrl('superpoint'))) ? 'superpoint' : 'disk'
  const spec = learnedDetector(id)
  if (spec && !(await useModelsStore().ensureReady([spec.modelId, spec.matcherModelId])))
    throw new Error(`${spec.label} and its LightGlue weights are needed for the coarse look`)
  return id
}

/**
 * Find candidate controls. `stableSetId` names a polygon layer (stableAreaLayers):
 * only candidates whose reference position lies inside one of its polygons are
 * kept, before they are spread over the block, but for a part of the block with none
 * inside, which keeps those outside (`stable.kept`). `searchSetId` names a polygon layer
 * whose extent is searched instead of the automatic area (searchAreaPlan).
 * → { candidates, result, area, stable: { name, rejected, kept } | null, coverage: { gaps, parts, widened } }
 */
export async function findGcpCandidates({
  referenceId,
  band = 1,
  matcher = FIND_GCPS_DEFAULTS.matcher,
  demId = null,
  stableSetId = null,
  searchSetId = null,
  limit = FIND_GCPS_DEFAULTS.candidates,
  onLog,
} = {}) {
  const external = useExternalStore(),
    recon = useReconstructionStore(),
    images = useImagesStore(),
    sensors = useSensorsStore(),
    projects = useProjectsStore()
  const terrain = matcher === 'terrain'
  // Terrain matches against the reference DEM; every other matcher against the image.
  const ortho = recon.ortho,
    cloud = recon.mainSparseCloud,
    refRaster = external.rasterById(terrain ? demId : referenceId)
  if (!ortho || !cloud || !refRaster)
    throw new Error(`Build an orthophoto and choose a reference ${terrain ? 'DEM' : 'raster'} first`)
  const file = await external.originalFile(refRaster.id)
  if (!file) throw new Error('The original reference raster is unavailable — re-import it')
  await Promise.all([ensureProjection(refRaster.crs), ensureProjection(projects.currentCrs)])
  if (terrain && isGeographic(refRaster.crs))
    throw new Error('Terrain matching needs a reference DEM in a projected (metric) CRS')
  const area = terrain ? { region: null, source: null } : await searchArea(refRaster, searchSetId)
  const used = await resolveMatcher(matcher)
  const prior = terrain || learnedDetector(used) ? await orthoPrior(ortho, cloud, refRaster) : null
  if (terrain && !prior)
    throw new Error(
      'Terrain matching needs a starting position: footprints of near-vertical photos, GPS, or a georeferenced orthophoto',
    )
  const rgb = band === 'rgb'
  const result = terrain
    ? null
    : await findReferenceMatches(
        {
          local: { cog: ortho.cog ?? null, previewUrl: ortho.previewUrl, width: ortho.width, height: ortho.height },
          reference: {
            file,
            width: refRaster.width,
            height: refRaster.height,
            band: rgb ? 0 : band - 1,
            rgb,
            region: area.region,
          },
          matcher: used,
          prior,
        },
        { onLog },
      )
  const frameModel = makeFrameModelResolver({
    calibration: cloud.calibration ? toRaw(cloud.calibration) : null,
    summary: toRaw(recon.summary),
    sensors: sensors.sensors,
  })
  const sourceImages = images.images.flatMap((image) => {
    const camera = cloud.cameras.get(image.uuid)
    if (!camera) return []
    const { dist, selfCal, fiducial, refraction, filmMissing } = frameModel(image)
    if (filmMissing) return []
    return [
      {
        uuid: image.uuid,
        name: image.name,
        toScan: makePinholeToMark({ K: camera.K, dist, selfCal, fiducial, refraction }),
      },
    ] // candidates become marks
  })
  const toProject = (p) => transform(p, refRaster.crs, projects.currentCrs)
  let stable = null,
    accept = null
  const stableSet = stableSetId ? useFootprintsStore().sets.find((s) => s.id === stableSetId) : null
  if (stableSet) {
    // Layers are stored in the project CRS; candidates come in the reference CRS. The
    // raw rings: read through the store's proxies, every vertex costs a tracked get.
    const inside = polygonAreaTest(toRaw(stableSet).footprints.map((f) => f.rings))
    stable = { name: stableSet.name, rejected: 0 }
    accept = (x, y) => {
      const ok = inside(...toProject([x, y]))
      if (!ok) stable.rejected++
      return ok
    }
  }
  const { found, result: matched } = terrain
    ? await terrainSearch({ ortho, cloud, dem: refRaster, file, prior, images: sourceImages, accept, limit, onLog })
    : {
        found: referenceGcpCandidates({
          points: cloud.points,
          images: sourceImages,
          ortho,
          reference: refRaster,
          accept,
          limit,
          ...result,
        }),
        result,
      }
  const geographic = isGeographic(projects.currentCrs),
    declared = metresToCrsUnits(refRaster.horizontalAccuracy, projects.currentCrs)
  const candidates = found.map((c) => {
    // Position and planimetric σ from the reference pixel, widened by the match's
    // own residual (core/sfm/referenceGcps.js referencePick).
    const { x, y, sigma } = referencePick(refRaster, ...c.reference, {
      toProject,
      geographic,
      declared,
      displayFactor: c.residualRefPx,
    })
    const round = (v) => (v == null ? null : Number(v.toPrecision(3)))
    return {
      ...c,
      x,
      y,
      selected: false,
      role: 'control',
      z: null,
      accuracyX: round(sigma),
      accuracyY: round(sigma),
      accuracyZ: null,
      verticalDatum: 'unknown',
    }
  })
  // Parts of the block the candidates leave without control: the GCP-held adjustment
  // extrapolates there, so a side without any can tilt (core/sfm/referenceGcps.js).
  const extent = blockExtentOf(cloud.points, ortho)
  const { gapGrid, gapEdge } = FIND_GCPS_TUNING
  const gaps = coverageGaps(candidates, extent, gapGrid, gapEdge)
  if (stable) {
    // Parts with no candidate on the stable ground keep the ones off it (referenceGcps.js).
    stable.kept = candidates.filter((c) => c.offStable).length
    if (stable.kept) {
      const held = new Set(gaps.map((g) => g.key))
      const parts = coverageGaps(
        candidates.filter((c) => !c.offStable),
        extent,
        gapGrid,
        gapEdge,
      ).filter((g) => !held.has(g.key))
      onLog?.(
        `${pluralize(stable.kept, 'candidate')} off the stable ground of "${stable.name}" kept, in ${parts.length === 1 ? 'the part' : 'parts'} of the block with none on it (${parts.map((g) => g.name ?? g.key).join(', ')}): check them for change since the reference`,
        'warn',
        'Georeferencing',
      )
    }
  }
  const widened = candidates.filter((c) => c.widened).length
  if (widened)
    onLog?.(
      `${pluralize(widened, 'candidate')} from the second search, in parts of the block the first left without control`,
      'info',
      'Georeferencing',
    )
  const warning = candidates.length ? coverageWarning(gaps, gapGrid) : null
  if (warning) onLog?.(warning, 'warn', 'Georeferencing')
  const coverage = { gaps: gaps.map((g) => g.name ?? g.key), parts: gapGrid ** 2, widened }
  return { candidates, result: matched, area, stable, matcher: used, prior, coverage }
}

// Coarse matcher ▸ Terrain: the sparse cloud aligned to the reference DEM by ICP from
// the prior (core/sfm/terrainControl.js), then tracks on the aligned surface as
// candidates. Returns them with a result shaped like the image matcher's, so the
// dialog shows it the same way (one coarse "tile", no matches).
async function terrainSearch({ ortho, cloud, dem, file, prior, images, accept, limit, onLog }) {
  const frame = orthoFrame(ortho)
  const n = cloud.points.length,
    points = new Float64Array(3 * n)
  for (let i = 0; i < n; i++) points.set(frame.fromSfm(cloud.points.xyz(i)), 3 * i)
  const local = Array.from({ length: n }, (_, i) => [
    (points[3 * i] - ortho.originX) / ortho.gsd,
    (ortho.originY - points[3 * i + 1]) / ortho.gsd,
  ])
  const initial = terrainInitial(prior, ortho, dem.geoTransform)
  const t = await alignTerrain(
    {
      points,
      dem: { file, width: dem.width, height: dem.height, geoTransform: { ...dem.geoTransform } },
      initial,
      misfit: prior.rms * Math.abs(dem.geoTransform.scaleX),
    },
    { onLog },
  )
  const gate = 3 * Math.max(t.rms, t.pixel)
  const imageByUuid = new Map(images.map((image) => [image.uuid, image]))
  const items = []
  for (let i = 0; i < n; i++) {
    const [u, v] = local[i]
    if (!(Math.abs(t.residual[i]) <= gate) || u < 0 || v < 0 || u >= ortho.width || v >= ortho.height) continue
    const x = t.positions[3 * i],
      y = t.positions[3 * i + 1]
    const px = worldToPixel(dem, x, y)
    items.push({
      pointIndex: i,
      local: [u, v],
      x,
      y,
      reference: [px.col, px.row],
      residual: t.residual[i],
      observations: trackObservations(cloud.points, i, imageByUuid),
    })
  }
  const found = terrainCandidates(items, {
    rms: t.rms,
    pixel: t.pixel,
    accept,
    width: ortho.width,
    height: ortho.height,
    limit,
  })
  onLog?.(
    `Terrain: ICP RMS ${t.rms.toFixed(1)} m with ${(100 * t.inlierFraction).toFixed(0)} % of the points in range; ${found.length} candidates on the aligned surface`,
    'info',
    'Georeferencing',
  )
  return {
    found,
    result: {
      matches: [],
      tiles: [{ H: null, inliers: 0, ratio: 1, local: null, reference: null }],
      kl: ortho.width / 1536,
      kr: 1,
      refined: false,
      coarse: null,
      terrain: { rms: t.rms, inlierFraction: t.inlierFraction, passes: t.passes, dz: t.dz },
      referencePreview: t.referencePreview,
    },
  }
}
