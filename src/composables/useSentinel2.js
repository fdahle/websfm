// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { useExternalStore } from '../stores/useExternalStore.js'
import { searchAreaPoints } from './useFindGcps.js'
import { fetchSentinel2Window } from '../workers/computeClient.js'
import { ensureProjection, transform } from '../core/crs.js'
import {
  S2_SEARCH_URL,
  S2_COLLECTION_1,
  s2SearchBody,
  s2Scenes,
  rankScenes,
  sceneWindow,
  windowOnTile,
  joinAnswers,
  s2RasterName,
  s2Attribution,
} from '../core/sentinel2.js'
import { bboxCentre, bboxSizeKm } from '../core/areaBox.js'
import { lonLatBox, splitBox } from '../core/longitude.js'
import { SENTINEL2_DEFAULTS } from '../core/defaults.user.js'
import { SENTINEL2_TUNING } from '../core/tuning.js'
import { formatLatLon } from '../core/crsSuggest.js'
import { pluralize } from '../core/textFormat.js'

// Find GCPs ▸ Sentinel-2 (Sentinel2Modal.vue): the Sentinel-2 L2A scenes over the
// search area, and one of them fetched as a reference orthophoto (core/sentinel2.js).

// The search area in lon/lat: → { points, bbox, source, kind, name } (searchAreaPoints)
// or null.
export async function sentinel2Area(searchSetId = null) {
  const area = await searchAreaPoints(searchSetId)
  if (!area?.points.length) return null
  const points = area.crs === 'EPSG:4326' ? area.points : area.points.map((p) => transform(p, area.crs, 'EPSG:4326'))
  const bbox = lonLatBox(points)
  return bbox ? { points, bbox, source: area.source, kind: area.kind, name: area.name } : null
}

// The scenes over `bbox`: asked once, or once each side of the 180° meridian.
async function askCatalogue({ bbox, ...query }) {
  return joinAnswers(await Promise.all(splitBox(bbox).map((part) => askOnce(s2SearchBody({ ...query, bbox: part })))))
}
async function askOnce(body) {
  const res = await fetch(S2_SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`The Sentinel-2 catalogue answered ${res.status} ${res.statusText}`.trim())
  return res.json()
}

// The scenes over `area` (sentinel2Area), best first (rankScenes): → { scenes, anyScene }.
// When none match, `anyScene` says whether the catalogue holds any scene over the area
// at all, whatever its cloud and date (one more query): no means the area is where
// Sentinel-2 does not image (the open sea), so the area is wrong, not the filters.
export async function searchSentinel2(
  area,
  { maxCloud = SENTINEL2_DEFAULTS.maxCloud, from = '', to = '' } = {},
  { onLog } = {},
) {
  const { bbox } = area
  const query = { bbox, maxCloud, from, to, limit: SENTINEL2_TUNING.searchLimit }
  let found = await askCatalogue(query)
  let scenes = rankScenes(s2Scenes(found, bbox))
  if (!scenes.length && found.features.length) {
    found = await askCatalogue({ ...query, collection: S2_COLLECTION_1 })
    scenes = rankScenes(s2Scenes(found, bbox))
  }
  let anyScene = true
  if (!scenes.length) {
    const filtered = maxCloud < 100 || !!from || !!to
    const any = filtered ? await askCatalogue({ bbox, maxCloud: null, limit: 1 }) : found
    anyScene = (any?.features?.length ?? 0) > 0
  }
  // Where it looked, so a log shows an area in the wrong place (a search with none found).
  const [lon, lat] = bboxCentre(bbox),
    { width, height } = bboxSizeKm(bbox)
  const where =
    `Sentinel-2 search around ${area.source} (${formatLatLon(lat, lon)}, ${width.toFixed(1)} × ` +
    `${height.toFixed(1)} km), less than ${maxCloud} % cloud${from || to ? `, ${from || '…'} to ${to || '…'}` : ''}`
  if (scenes.length) onLog?.(`${where}: ${pluralize(scenes.length, 'scene')}`, 'info', 'Import')
  else if (anyScene)
    onLog?.(`${where}: no scene; the area has scenes with more cloud or from other dates`, 'info', 'Import')
  else
    onLog?.(
      `${where}: the catalogue holds no scene of the area at any date. Sentinel-2 images land and coastal ` +
        'waters, not the open sea: check where the search area is.',
      'warn',
      'Import',
    )
  return { scenes, anyScene }
}

// The pixel window of `scene` that a fetch reads over `area` (sceneWindow; throws as it does).
async function areaWindow(scene, area) {
  const crs = `EPSG:${scene.epsg}`
  await ensureProjection(crs)
  const points = area.points.map((p) => transform(p, 'EPSG:4326', crs))
  const { padFraction, minPad, maxPx } = SENTINEL2_TUNING
  return sceneWindow(scene.transform, scene.shape, points, { padFraction, minPad, maxPx })
}

// Where that window sits on the scene's thumbnail (windowOnTile), or null when it
// cannot be read (outside the scene, too wide).
export async function sentinel2Outline(scene, area) {
  try {
    return windowOnTile(await areaWindow(scene, area), scene.shape)
  } catch {
    return null
  }
}

// Read `scene` over `area`, import it as a reference orthophoto with its σ XY, and
// return the raster's record.
export async function fetchSentinel2Scene(scene, area, { onLog } = {}) {
  const crs = `EPSG:${scene.epsg}`
  const { loQ, hiQ } = SENTINEL2_TUNING
  const window = await areaWindow(scene, area)
  const t0 = performance.now()
  // Plain strings: the scene may be a reactive proxy, which a worker message cannot carry.
  const hrefs = { red: scene.hrefs.red, green: scene.hrefs.green, blue: scene.hrefs.blue }
  const { bytes } = await fetchSentinel2Window({ hrefs, window, epsg: scene.epsg, loQ, hiQ })
  const external = useExternalStore()
  const file = new File([bytes], s2RasterName(scene), { type: 'image/tiff' })
  const meta = await external.importRaster(file, { forceKind: 'ortho', origin: 'sentinel2' })
  if (!meta) throw new Error('The fetched Sentinel-2 window could not be imported')
  await external.setRasterAccuracy(meta.id, { horizontalAccuracy: SENTINEL2_DEFAULTS.horizontalAccuracy })
  onLog?.(
    `Sentinel-2 ${scene.date} (${scene.tile}): ${window.width} × ${window.height} px at ${window.res} m in ${crs}, ` +
      `${(bytes.byteLength / 1e6).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s, read on one ` +
      `worker. ${s2Attribution(scene.date.slice(0, 4))}.`,
    'success',
    'Import',
  )
  return meta
}
