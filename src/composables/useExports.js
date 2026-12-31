// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { ref, computed, watch } from 'vue'
import { createRasterExports } from './exports/rasters.js'
import { createSfmProjectExports } from './exports/sfmProject.js'
import { createWebPageExport } from './exports/webPage.js'
import { createMetashapeExport } from './exports/metashape.js'
import { createCloudExports } from './exports/clouds.js'
import { createTabularExports } from './exports/tabular.js'
import { createMeasurementExports } from './exports/measurements.js'
import { crsTagInfo } from '../core/products/geotiff.js'
import { useLog } from './useLog.js'
import { downloadBlob } from '../utils/download.js'
import { showToast } from './useToasts.js'
import * as opfs from '../utils/opfs.js'
import { useProjectsStore } from '../stores/useProjectsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useMatchesStore } from '../stores/useMatchesStore.js'
import { useExternalStore } from '../stores/useExternalStore.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { useFootprintsStore } from '../stores/useFootprintsStore.js'
import { useVectors3dStore, LINES3D_LAYER } from '../stores/useVectors3dStore.js'
import { LINES3D_SET, digitizedSet } from '../core/sfm/digitize3d.js'
import { applySimilarity } from '../core/products/georef.js'
import { datumLabel, heightShifter } from '../core/verticalDatum.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useScaleBarsStore } from '../stores/useScaleBarsStore.js'
import { storeToRefs } from 'pinia'
import { polygonSetToGeoJson } from '../core/io/geojson.js'
import { cutFeatures } from '../core/io/antimeridian.js'
import { vectorSetToKml } from '../core/io/kml.js'
import { vectorsToDxf, vectorsToShapefiles, gpkgTableName, splitFeatures } from '../core/io/vectorFormats.js'
import { exportGeoPackage } from '../workers/computeClient.js'
import { crsWkt } from '../core/crsRegistry.js'
import { zipParts } from '../utils/zip.js'
import { ensureProjection, transform, metresPerCrsUnit, linearCrsUnit, isGeographic, xTurn } from '../core/crs.js'
import { similarityForExport } from '../core/products/exportFrame.js'
import { pluralize } from '../core/textFormat.js'
import { fileSafe, exportFileName } from '../core/exportNames.js'
import { georefFrameOf } from '../core/products/frameSpec.js'
import { photoGridBuilder } from '../core/products/photoGrid.js'
import { annotationPage, georeferenceAnnotation, iiifImageUri, resolveIiifImages } from '../core/io/allmaps.js'
import { PHOTO_GRID_TUNING, EXPORT_TUNING } from '../core/tuning.js'
import { msg } from '../core/i18n/msg.js'
import { txError } from './useI18n.js'
import { stacItem, rasterAssetFile, exportedRaster } from '../core/products/stacItem.js'
import { gridAligned } from '../core/products/warp.js'
import { defaultExportName } from '../core/exportNames.js'
import { captureSeconds } from '../core/sfm/rollingShutter.js'
import { APP_VERSION } from '../utils/appBuild.js'

// Camera-params + product export funnel, lifted out of App.vue. Owns `exportKind`
// (which export dialog is open); the Ribbon command dispatch sets it and the
// template's ExportModal binds to it. The exporters themselves live in exports/
// (tabular, clouds, sfmProject, rasters); this keeps the dialog state, the run
// dispatch and the "download the original" actions. The reactive state it reads is injected as
// refs so the composable stays free of store wiring. Injected deps (all refs):
//   poses, sensors, images, matchStore, clouds, selectedCloud, mainSparseCloud,
//   dem, ortho, georef, currentProjectName, currentCrs, summary
// plus `effectiveFrameSpec` — THE unit resolver (useReconstructionStore). Export
// must not decide independently what a coordinate means.
// plus `progress` — usePipeline's progress handle, for the exports (undistorted images,
// the web page) that are minutes of work rather than a serialization.
export function useExports({
  poses,
  sensors,
  images,
  matchStore,
  clouds,
  selectedCloud,
  mainSparseCloud,
  dem,
  ortho,
  georef,
  currentProjectName,
  currentCrs,
  summary,
  progress,
  effectiveFrameSpec,
}) {
  const { log } = useLog()
  const projects = useProjectsStore()
  // Keypoints and matches are read from disk on demand.
  const imagesStore = useImagesStore()
  const matchesStore = useMatchesStore()
  const external = useExternalStore()
  const recon = useReconstructionStore()
  const footprints = useFootprintsStore()

  // File naming, shared by every exporter.
  const projectBase = () => currentProjectName.value || 'project'
  // A cloud's own name in its file name, so two exported clouds never collide.
  // "Imported (south.laz)" → "Imported_south": the source extension would read as
  // the export's format (core/exportNames.js fileSafe).
  const cloudFileBase = (cloud, target) =>
    target && fileSafe(cloud.name) ? `${projectBase()}-${fileSafe(cloud.name)}` : `${projectBase()}-${cloud.kind}`
  // Parse the current DEM's CRS into an EPSG code + geographic flag for GeoTIFF /
  // .prj. The working CRS is a proj4 string or "EPSG:xxxx"; only the latter yields a
  // code (else the geotransform is still written, without a CRS).
  const crsInfo = crsTagInfo

  // The similarity a cloud/mesh/measurement export applies, from THE resolver
  // (core/products/exportFrame.js holds the rule).
  async function exportSimilarity() {
    return similarityForExport(await effectiveFrameSpec?.())
  }
  // Poses, calibration, fiducials, keypoints, matches (exports/tabular.js).
  const {
    estimatedPoses,
    doExportPoses,
    doExportSensors,
    doExportCameraFiducials,
    doExportImageFiducials,
    saveJson,
    doExportKeypoints,
    doExportMatches,
    swapPairs,
  } = createTabularExports({
    currentCrs,
    exportSimilarity,
    images,
    imagesStore,
    log,
    matchStore,
    matchesStore,
    poses,
    projectBase,
    sensors,
    sparseCloud: () => mainSparseCloud.value,
    summary,
  })

  // Which export dialog is open ('cloud' | 'model' | 'colmap' | 'undistorted' | 'dem' |
  // 'ortho' | 'measurements' | 'poses' | 'sensors' | 'vectors' …), or null.
  const exportKind = ref(null)
  // The cloud a sidebar "Download…" opened the dialog for (its id), or null for the
  // ribbon's "the selected cloud, else the first"; for 'vectors', the layer's id.
  // Cleared whenever the dialog closes, so a later ribbon export never inherits it.
  const exportTarget = ref(null)
  watch(exportKind, (kind) => {
    if (!kind) exportTarget.value = null
  })

  // The exports that write one of several things (a cloud, a mesh, a DEM, an
  // orthophoto) offer them all in the dialog's Source select. Each is
  // { id, name, kind, count, textured, main }, the main one of its kind marked.
  const isPointCloud = (c) =>
    c && c.kind !== 'mesh' && (c.kind === 'dense' ? c.count > 0 : (c.points?.length ?? c.count) > 0)
  const isMesh = (c) => c?.kind === 'mesh' && c.count > 0
  const mainIds = () =>
    new Set([recon.mainSparseCloud?.id, recon.mainDenseCloud?.id, recon.mainMeshCloud?.id].filter(Boolean))
  const choiceOf = (c, main) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    count: c.kind === 'sparse' ? (c.points?.length ?? c.count ?? 0) : (c.count ?? 0),
    textured: !!(c.uv && c.texture),
    main: main.has(c.id),
  })
  function choicesFor(kind) {
    if (kind === 'cloud' || kind === 'mesh' || kind === 'tiles3d' || kind === 'webPage') {
      const main = mainIds()
      const fits = kind === 'cloud' ? isPointCloud : kind === 'mesh' ? isMesh : (c) => isMesh(c) || isPointCloud(c)
      // Meshes first for 3D Tiles (the usual deliverable), then dense before sparse.
      const rank = { mesh: 0, dense: 1, sparse: 2 }
      return clouds.value
        .filter(fits)
        .map((c) => choiceOf(c, main))
        .sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3))
    }
    if (kind === 'dem' || kind === 'ortho') {
      const mainId = (kind === 'dem' ? dem.value : ortho.value)?.id
      return recon.rasterProducts
        .filter((p) => p.kind === kind)
        .map((p) => ({ id: p.id, name: p.name, kind, count: 0, textured: false, main: p.id === mainId }))
    }
    return []
  }
  const exportChoices = computed(() => choicesFor(exportKind.value))
  // A ribbon export opens on the one the user has selected, when it fits, else a
  // textured mesh (the main one, else the newest), the main mesh, the main dense
  // cloud, then the main sparse model, as the kind allows.
  function defaultTarget(kind) {
    const choices = choicesFor(kind)
    if (!choices.length) return null
    if (kind === 'dem' || kind === 'ortho') return choices.find((c) => c.main)?.id ?? choices[0].id
    // A selected sparse model gives way to a dense cloud or mesh: a project opens with
    // its sparse model selected, which says nothing about what to export.
    const selected = choices.find((c) => c.id === recon.selectedCloudId)
    if (selected && (selected.kind !== 'sparse' || !choices.some((c) => c.kind !== 'sparse'))) return selected.id
    const order = [
      ...choices.filter((c) => c.kind === 'mesh' && c.textured && c.main),
      ...choices.filter((c) => c.kind === 'mesh' && c.textured).reverse(), // the newest
      ...choices.filter((c) => c.kind === 'mesh' && c.main),
      ...choices.filter((c) => c.kind === 'dense' && c.main),
      ...choices.filter((c) => c.kind === 'sparse' && c.main),
      ...choices,
    ]
    return order[0].id
  }
  watch(exportKind, (kind) => {
    if (kind && exportTarget.value == null && ['cloud', 'mesh', 'tiles3d', 'dem', 'ortho'].includes(kind))
      exportTarget.value = defaultTarget(kind)
  })
  // The dialog's Source select.
  function setExportTarget(id) {
    if (exportChoices.value.some((c) => c.id === id)) exportTarget.value = id
  }
  const exportTargetCloud = computed(() => clouds.value.find((c) => c.id === exportTarget.value) ?? null)
  // For 'dem' / 'ortho': the product a sidebar Download… (or its tab's Export) opened
  // the dialog for; null for the ribbon's, which exports the main one.
  const exportTargetProduct = computed(() =>
    exportKind.value === 'dem' || exportKind.value === 'ortho'
      ? (recon.rasterProducts.find((p) => p.id === exportTarget.value) ?? null)
      : null,
  )
  const exportTargetVectorSet = computed(() => {
    if (exportKind.value !== 'vectors') return null
    // The 3D lines are placed when they are written (lines3dForExport).
    if (exportTarget.value === LINES3D_SET) return { id: LINES3D_SET, name: LINES3D_LAYER, source: 'digitized' }
    return footprints.sets.find((s) => s.id === exportTarget.value) ?? null
  })
  // Export ▸ Measurements from a saved-measurements list: that list's records
  // ({ ids, label }), or null for every saved measurement. Cleared with the dialog too.
  const exportMeasurementScope = ref(null)
  watch(exportKind, (kind) => {
    if (kind !== 'measurements') exportMeasurementScope.value = null
  })
  function openMeasurementExport(scope = null) {
    exportKind.value = 'measurements'
    exportMeasurementScope.value = scope?.ids ? { ids: [...scope.ids], label: scope.label ?? '' } : null
  }

  // Sidebar ▸ right-click ▸ Download… on a cloud or mesh: the same dialog as the
  // ribbon, aimed at that one cloud.
  function openCloudExport(id) {
    const cloud = clouds.value.find((c) => c.id === id)
    if (!cloud) return
    exportKind.value = cloud.kind === 'mesh' ? 'mesh' : 'cloud'
    exportTarget.value = id
  }

  // Sidebar ▸ Download… on a DEM / orthophoto, main or not: its export dialog.
  function openProductExport(id) {
    const product = recon.rasterProducts.find((p) => p.id === id)
    if (!product) return
    exportKind.value = product.kind
    exportTarget.value = id
  }

  // Sidebar ▸ Download… on an imported reference raster: the file as imported.
  async function downloadRasterOriginal(id) {
    const meta = external.rasters.find((r) => r.id === id)
    const file = await external.originalFile(id).catch(() => null)
    if (!file) {
      log(
        `${meta?.name ?? 'Raster'}: the original file is not stored in this project — re-import it to download it`,
        'warn',
        'Export',
      )
      return
    }
    downloadBlob(file.name || meta?.name || 'raster.tif', file)
  }

  // Sidebar ▸ Download original on a source image: the bytes as imported (the OPFS
  // copy is the authority; an in-session image falls back to its blob: URL).
  async function downloadImageOriginal(id) {
    const img = images.value.find((i) => i.id === id)
    if (!img) return
    let blob = await opfs.loadImageBlob(projects.currentProjectId, img.uuid).catch(() => null)
    if (!blob && img.url)
      blob = await fetch(img.url)
        .then((r) => r.blob())
        .catch(() => null)
    if (!blob) {
      log(`${img.name}: the image file is no longer available`, 'warn', 'Export')
      return
    }
    downloadBlob(img.name || `${img.uuid}.jpg`, blob)
  }

  // Download… on a vector layer's sidebar row, and Export ▸ Footprints for the image
  // footprints: the export dialog for that layer.
  function openVectorExport(id) {
    if (!footprints.sets.some((s) => s.id === id)) return
    exportKind.value = 'vectors'
    exportTarget.value = id
  }
  // Export ▸ 3D Lines, and Digitize 3D's Export….
  function openLines3dExport() {
    exportKind.value = 'vectors'
    exportTarget.value = LINES3D_SET
  }
  function openFootprintExport() {
    if (footprints.footprintSet) openVectorExport(footprints.footprintSet.id)
  }

  // The 3D lines in the frame every export uses: the project CRS when georeferenced, else
  // metres by the scale bars or model units. → { set, crs, verticalDatum }
  async function lines3dForExport() {
    const store = useVectors3dStore()
    await store.solve()
    const frame = await exportSimilarity()
    const { set, left, missing } = digitizedSet(store.solved, {
      place: (p) => (frame.sim ? applySimilarity(frame.sim, p) : p),
      name: LINES3D_LAYER,
    })
    if (!set.footprints.length) throw new Error('no 3D line has enough vertices marked in two aligned photos')
    if (left || missing)
      log(
        `3D lines: left out ${[left && pluralize(left, 'line'), missing && pluralize(missing, 'vertex', 'vertices')]
          .filter(Boolean)
          .join(' and ')} without a 3D position (mark them in a second aligned photo)`,
        'warn',
        'Export',
      )
    if (!frame.crs)
      log(
        `3D lines: written in ${frame.unit === 'm' ? 'metres in the model’s own frame' : 'model units'}, as the project has no georeference`,
        'info',
        'Export',
      )
    return { set, crs: frame.crs, verticalDatum: frame.verticalDatum ?? 'unknown' }
  }

  // The heights of 3D lines written with longitude and latitude: in metres, above what the
  // format measures from (GeoJSON the WGS 84 ellipsoid, KML sea level). Where the project's
  // heights cannot be converted they stay as they are, and the log says so.
  async function lonLatHeights(format, crs, verticalDatum) {
    const metres = metresPerCrsUnit(crs) ?? 1
    const to = format === 'kml' ? 'geoid:EGM96' : format === 'geojson' ? 'ellipsoidal' : verticalDatum
    const shift = await heightShifter(verticalDatum, to)
    if (!shift)
      log(
        `3D lines: heights kept as they are (${datumLabel(verticalDatum)}): they cannot be converted to ` +
          `${datumLabel(to)}, which ${format === 'kml' ? 'KML' : 'GeoJSON'} measures from. Set the project’s height datum to convert them.`,
        'warn',
        'Export',
      )
    return (z, lonLat) => z * metres + (shift?.(...lonLat) ?? 0)
  }

  // A vector layer as GeoJSON (project CRS, or WGS 84 with `coords` 'wgs84') or KML
  // (always WGS 84), its polygons or lines as stored.
  async function doExportVectors({ format, coords, fileName }, layer) {
    if (!layer) return
    const digitized = layer.source === 'digitized' ? await lines3dForExport() : null
    const set = digitized?.set ?? layer
    const projectCrs = currentCrs.value && currentCrs.value !== 'local' ? currentCrs.value : null
    const crs = digitized ? digitized.crs : projectCrs
    const wgs84 = crs && (format === 'kml' || coords === 'wgs84')
    if ((format === 'kml' || coords === 'wgs84') && !crs) throw new Error('the project has no CRS to convert from')
    if (wgs84) await ensureProjection(crs)
    const height = wgs84 && digitized ? await lonLatHeights(format, crs, digitized.verticalDatum) : null
    const toLonLat = wgs84
      ? (c) => {
          const p = transform([c[0], c[1]], crs, 'EPSG:4326')
          return height ? [p[0], p[1], height(c[2], p)] : p
        }
      : null
    const name = exportFileName(fileName, fileSafe(set.name) || 'polygons')
    // Shapefile and GeoPackage name their CRS by its WKT (the EPSG catalog's); DXF has none.
    const outCrs = wgs84 ? 'EPSG:4326' : crs
    const epsg = outCrs ? Number(/^EPSG:(\d+)$/i.exec(outCrs)?.[1]) || null : null
    const wkt = epsg && (format === 'shp' || format === 'gpkg') ? await crsWkt(epsg) : null
    if (outCrs && (format === 'shp' || format === 'gpkg') && !wkt)
      log(`"${set.name}": no definition found for ${outCrs}, so the file names no CRS`, 'warn', 'Export')
    if (format === 'kml') {
      downloadBlob(`${name}.kml`, vectorSetToKml(set, { toLonLat }), 'application/vnd.google-earth.kml+xml')
    } else {
      // Over the 180° meridian, cut there (in WGS 84, or a project CRS whose x ends there).
      const fc = cutFeatures(polygonSetToGeoJson(set, { crs, reproject: toLonLat }), outCrs ? xTurn(outCrs) : null)
      if (format === 'dxf') downloadBlob(`${name}.dxf`, vectorsToDxf(fc, { layer: set.name }), 'application/dxf')
      else if (format === 'shp') {
        const files = vectorsToShapefiles(fc, { base: name, prj: wkt })
        downloadBlob(`${name}.zip`, new Blob(await zipParts(files), { type: 'application/zip' }))
        const { polygons, lines } = splitFeatures(fc)
        if (polygons.length && lines.length)
          log(`"${set.name}": polygons and lines written as two Shapefiles, one per geometry type`, 'info', 'Export')
      } else if (format === 'gpkg') {
        const srs = wkt ? { id: epsg, organization: 'EPSG', orgId: epsg, name: crs, wkt } : null
        const { blob } = await exportGeoPackage({ fc, table: gpkgTableName(set.name), srs, description: set.name })
        downloadBlob(`${name}.gpkg`, blob)
      } else downloadBlob(`${name}.geojson`, JSON.stringify(fc), 'application/geo+json')
    }
    const noun = set.kind === 'lines' ? 'line' : 'polygon'
    const label = { kml: 'KML', dxf: 'DXF', shp: 'Shapefile', gpkg: 'GeoPackage' }[format] ?? 'GeoJSON'
    log(
      `Exported ${pluralize(set.footprints.length, noun)} of "${set.name}" as ${label}` +
        (wgs84 ? ' in WGS 84' : crs ? ` in ${crs}` : ''),
      'success',
      'Export',
    )
  }

  // Export ▸ Allmaps: each aligned photo as a Georeference Annotation (core/io/allmaps.js),
  // its control points the photo's ground grid in the georeferenced model, the same one
  // the map's Photos layer draws (core/products/photoGrid.js). On the main thread: a
  // grid is ~0.3 ms a photo.
  // What reading the photos' info.json found, in the log: scaled copies (info), photos of
  // another shape left out and servers not reached (warn), a version other than the
  // dialog's (info). One line each, with a count and an example.
  function reportIiifImages(placed, served, iiifVersion) {
    const of = (status) => placed.map((p, i) => ({ p, s: served[i] })).filter(({ s }) => s.status === status)
    const ex = ({ p, s }) =>
      `${p.img.name} ${p.img.meta.width} × ${p.img.meta.height} px, served ${s.width} × ${s.height} px`
    const scaled = of('scaled'),
      mismatch = of('mismatch'),
      unreachable = of('unreachable')
    if (scaled.length)
      log(
        `Allmaps: ${pluralize(scaled.length, 'photo')} served at another size, control points scaled to it (${ex(scaled[0])})`,
        'info',
        'Export',
      )
    if (mismatch.length)
      log(
        `${pluralize(mismatch.length, 'photo')} left out: the IIIF image is another shape than the photo, a crop or a ` +
          `turned scan, which no scaling fits (${ex(mismatch[0])})`,
        'warn',
        'Export',
      )
    if (unreachable.length)
      log(
        `Could not read the IIIF image information of ${pluralize(unreachable.length, 'photo')} ` +
          `(${unreachable[0].p.uri}/info.json: ${unreachable[0].s.error}); written for the size they were imported at. ` +
          'Check the image address, and that the server allows other sites to read it (CORS)',
        'warn',
        'Export',
      )
    const versions = [...new Set(served.map((s) => s.version).filter((v) => v && v !== iiifVersion))]
    if (versions.length)
      log(`Allmaps: the server speaks IIIF Image API ${versions.join(' and ')}, written as such`, 'info', 'Export')
  }

  async function doExportAllmaps({ fileName, iiifTemplate, iiifVersion }) {
    const t0 = performance.now()
    const frame = georefFrameOf(recon.currentFrameSignature)
    const cloud = mainSparseCloud.value
    if (!frame || !cloud?.cameras?.size) throw new Error('the sparse model is not georeferenced')
    const crs = currentCrs.value
    await ensureProjection(crs)
    const toLonLat = (c) => transform(c, crs, 'EPSG:4326')
    const gridFor = photoGridBuilder({
      cameras: cloud.cameras,
      pos: cloud.points?.pos,
      toMap: frame.fromSfm,
      frameModel: recon.frameModelFor,
    })
    const aligned = images.value.filter((img) => img.uuid && cloud.cameras.has(img.uuid))
    log(
      `Allmaps: ${pluralize(aligned.length, 'aligned photo')} of ${images.value.length.toLocaleString('en')}, ` +
        `IIIF images at ${iiifTemplate.trim()} (Image API ${iiifVersion}); control points: each photo's ` +
        `${PHOTO_GRID_TUNING.gridCells + 1} × ${PHOTO_GRID_TUNING.gridCells + 1} rays cast onto the tie points ` +
        `from ${crs}, written in WGS 84, thin plate spline`,
      'info',
      'Export',
    )
    // The ground grids first, then each photo's IIIF image as the server describes it:
    // its size (a scaled copy scales the control points) and its API version.
    const placed = []
    const noGrid = []
    for (const img of aligned) {
      const grid = gridFor(img)
      if (grid && img.meta?.width > 0 && img.meta?.height > 0) {
        placed.push({ img, grid, uri: iiifImageUri(iiifTemplate, img.name) })
      } else noGrid.push(img.name)
    }
    if (noGrid.length) {
      log(
        `${pluralize(noGrid.length, 'aligned photo')} left out, with no ground under enough of the photo ` +
          `(a camera below the tie points, a view past the horizon, or no image size): ${noGrid.slice(0, 5).join(', ')}` +
          (noGrid.length > 5 ? ' …' : ''),
        'warn',
        'Export',
      )
    }
    const served = await resolveIiifImages(
      placed.map((p) => ({ uri: p.uri, width: p.img.meta.width, height: p.img.meta.height })),
      async (uri) => {
        const res = await fetch(`${uri}/info.json`, { signal: AbortSignal.timeout(EXPORT_TUNING.iiifInfoTimeoutMs) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      },
    )
    reportIiifImages(placed, served, iiifVersion)
    const annotations = []
    placed.forEach((p, i) => {
      const s = served[i]
      if (s.status === 'mismatch') return
      const annotation = georeferenceAnnotation({
        grid: p.grid,
        width: s.width,
        height: s.height,
        uri: p.uri,
        version: s.version ?? iiifVersion,
        toLonLat,
      })
      if (annotation) annotations.push(annotation)
    })
    if (!annotations.length) throw new Error('no aligned photo could be placed on the ground')
    const name = `${exportFileName(fileName, `${projectBase()}-allmaps`)}.json`
    downloadBlob(name, JSON.stringify(annotationPage(annotations)), 'application/json')
    // The project keeps the address for its next export.
    recon.setIiifImages({ template: iiifTemplate, version: iiifVersion })
    const skipped = images.value.length - aligned.length
    log(
      `Exported ${pluralize(annotations.length, 'photo')} as Georeference Annotations for Allmaps ("${name}")` +
        (skipped ? `; ${pluralize(skipped, 'photo')} not in the sparse model` : '') +
        ` in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'success',
      'Export',
    )
  }

  // Export DEM / Orthophoto ▸ STAC Item: `<file>.stac.json` beside the raster
  // (core/products/stacItem.js), with its footprint in longitude and latitude, the CRS,
  // the grid when written as built, the photos' capture span and the product's note.
  async function writeStacItem(kind, settings, product) {
    const d = product ?? (kind === 'dem' ? recon.dem : recon.ortho)
    const file = rasterAssetFile(kind, settings.format)
    if (!d || !file) return
    // The dialog sends outputCrs only for a reprojection, a cellSize only for a new one.
    const reproject = !!settings.outputCrs
    const crs = reproject ? settings.outputCrs : d.crs
    if (!crs || crs === 'local') {
      log('STAC Item not written: a product in the local frame has no place on the globe', 'warn', 'Export')
      return
    }
    const name = exportFileName(
      settings.fileName,
      defaultExportName(kind, { format: settings.format, base: projectBase(), crs: reproject ? crs : null }),
    )
    // The grid the file holds, as the export writes it (core/products/stacItem.js).
    const aligned = gridAligned({
      originX: d.originX,
      originY: d.originY,
      gsd: kind === 'dem' && d.cog ? (d.fullGsd ?? d.gsd) : d.gsd,
    })
    const out = exportedRaster(kind, d, settings, { aligned })
    const w = out.width,
      h = out.height,
      gsd = out.gsd
    await ensureProjection(d.crs)
    const toLonLat = (x, y) => transform([x, y], d.crs, 'EPSG:4326')
    const x0 = d.originX,
      y0 = d.originY,
      x1 = x0 + w * gsd,
      y1 = y0 - h * gsd
    const corners = [toLonLat(x0, y0), toLonLat(x1, y0), toLonLat(x1, y1), toLonLat(x0, y1)]
    const resampled = out.regridded
    const times = imagesStore.images.map((img) => captureSeconds(img.meta)).filter(Number.isFinite)
    const item = stacItem({
      id: name,
      kind,
      title: d.name || (kind === 'dem' ? 'DEM' : 'Orthophoto'),
      crs,
      corners,
      grid: resampled ? null : { width: w, height: h, originX: x0, originY: y0, gsd },
      gsd: resampled || !metresPerCrsUnit(d.crs) ? null : gsd * metresPerCrsUnit(d.crs),
      captured: times.length ? [Math.min(...times), Math.max(...times)] : null,
      created: new Date().toISOString(),
      software: `WebSfM ${APP_VERSION}`,
      asset: { href: `${name}.${file.ext}`, type: file.type },
      band:
        kind === 'dem'
          ? {
              nodata: out.nodata,
              unit: isGeographic(crs) ? 'm' : linearCrsUnit(crs).replace('CRS units', ''),
            }
          : null,
      verticalDatum: out.verticalDatum,
      description: d.note ?? null,
    })
    downloadBlob(`${name}.stac.json`, JSON.stringify(item, null, 2), 'application/geo+json')
    log(`STAC Item written beside "${name}.${file.ext}" ("${name}.stac.json")`, 'info', 'Export')
  }

  async function onExportRun(settings) {
    const kind = exportKind.value,
      target = exportTargetCloud.value,
      product = exportTargetProduct.value,
      vectorSet = exportTargetVectorSet.value
    const measurementIds = exportMeasurementScope.value?.ids ?? null
    exportKind.value = null
    try {
      if (kind === 'cloud') await doExportCloud(settings, target)
      else if (kind === 'mesh') await doExportMesh(settings, target)
      else if (kind === 'model') await doExportModel(settings)
      else if (kind === 'colmap') await doExportColmap(settings)
      else if (kind === 'undistorted') await doExportUndistorted(settings)
      else if (kind === 'tiles3d') await doExportTiles3d(settings, target)
      else if (kind === 'dem') await doExportDem(settings, product)
      else if (kind === 'ortho') await doExportOrtho(settings, product)
      else if (kind === 'measurements') await doExportMeasurements({ ...settings, ids: measurementIds })
      else if (kind === 'poses') await doExportPoses(settings)
      else if (kind === 'sensors') doExportSensors(settings)
      else if (kind === 'cameraFiducials') doExportCameraFiducials(settings)
      else if (kind === 'imageFiducials') doExportImageFiducials(settings)
      else if (kind === 'keypoints') await doExportKeypoints(settings)
      else if (kind === 'matches') await doExportMatches(settings)
      else if (kind === 'vectors') await doExportVectors(settings, vectorSet)
      else if (kind === 'allmaps') await doExportAllmaps(settings)
      else if (kind === 'webPage') {
        const product = (id) => recon.rasterProducts.find((p) => p.id === id) ?? null
        const anyRaster = (id) => {
          if (!id) return null
          const prod = product(id)
          if (prod) return prod
          const ext = external.rasterById(id)
          return ext ? { ...ext, external: true } : null
        }
        const model = (id) => clouds.value.find((c) => c.id === id) ?? null
        const lines3d = useVectors3dStore().layerSet
        const vectorSets = [
          ...footprints.sets.filter((s) => !(s.source === 'computed' && s.kind !== 'lines') && s.visible !== false),
          ...(lines3d ? [lines3d] : []),
        ]
        await doExportWebPage(settings, {
          ortho: product(settings.orthoId),
          dem: product(settings.demId),
          compare: anyRaster(settings.compareId),
          vectorSets,
          mesh: model(settings.meshId),
          cloud: model(settings.cloudId),
        })
      }
      if ((kind === 'dem' || kind === 'ortho') && settings.stac) await writeStacItem(kind, settings, product)
    } catch (err) {
      const detail = String(err?.message ?? err)
      log(`Export failed: ${detail}`, 'error', 'Export')
      showToast(msg('toast.exportFailed'), { detail: txError(err), kind: 'error', ms: 6000 })
    }
  }

  // The same without the dialog, for a script (scriptProject.js): `id` a cloud, mesh or
  // raster, or null for the main one. onExportRun reads kind and target before it waits.
  async function runExport(kind, settings, id = null) {
    exportKind.value = kind
    exportTarget.value = id
    const done = onExportRun(settings)
    exportTarget.value = null
    await done
  }

  // Clouds, meshes, the model JSON and 3D Tiles (exports/clouds.js).
  const {
    sparseCloud,
    doExportCloud,
    doExportMesh,
    doExportModel,
    doExportTiles3d,
    cloudTiles,
    meshTiles,
    cloudExportBase,
  } = createCloudExports({
    cloudFileBase,
    clouds,
    currentCrs,
    effectiveFrameSpec,
    exportSimilarity,
    images,
    log,
    mainSparseCloud,
    projectBase,
    saveJson,
    selectedCloud,
    sensors,
    summary,
  })

  // The results as a page for any web host (exports/webPage.js).
  const { doExportWebPage } = createWebPageExport({
    cloudTiles,
    crsInfo,
    effectiveFrameSpec,
    estimatedPoses,
    exportSimilarity,
    async externalRaster(meta) {
      const file = (await external.displayFile(meta.id)) ?? (await external.originalFile(meta.id))
      if (file) return { file }
      if (meta.kind === 'dem') {
        const src = await external.ensureRasterLoaded(meta.id)
        if (src) {
          const win = await src.readWindow()
          if (win?.data?.length) return { plane: Float32Array.from(win.data) }
        }
      }
      return null
    },
    log,
    meshTiles,
    progress,
    projectBase,
    projectCrs: () => currentCrs.value,
  })

  // COLMAP / interchange projects and undistorted images (exports/sfmProject.js).
  const { doExportMetashape } = createMetashapeExport({
    currentCrs,
    images,
    sensors,
    sparseCloud,
    summary,
    gcps: storeToRefs(useGcpsStore()).gcps,
    scaleBars: storeToRefs(useScaleBarsStore()).bars,
    effectiveFrameSpec,
    log,
    projectBase,
  })
  const { doExportColmap, doExportUndistorted } = createSfmProjectExports({
    doExportModel,
    doExportMetashape,
    images,
    imagesStore,
    log,
    matchStore,
    matchesStore,
    progress,
    projectBase,
    projects,
    saveJson,
    sensors,
    sparseCloud,
    summary,
    swapPairs,
  })

  // DEM / orthophoto files and the Products ▾ derivatives (exports/rasters.js).
  const { doExportDem, doExportOrtho, exportContours, exportTerrain, exportClipped } = createRasterExports({
    addLineSet: footprints.addLineSet,
    crsInfo,
    dem,
    images,
    log,
    ortho,
    projectBase,
  })

  // Saved measurements as CSV / GeoJSON (exports/measurements.js).
  const { doExportMeasurements, exportCrsFor: measurementExportCrs } = createMeasurementExports({
    currentCrs,
    effectiveFrameSpec,
    exportSimilarity,
    log,
    projectBase,
  })

  // What the open export dialog's names start from (core/exportNames.js
  // defaultExportName): the cloud's or mesh's own export name, else the project's.
  const exportNameBase = computed(() => {
    const kind = exportKind.value
    if (kind === 'cloud' || kind === 'mesh') return cloudExportBase(kind, exportTargetCloud.value)
    if (kind === 'vectors') return fileSafe(exportTargetVectorSet.value?.name) || 'polygons'
    return projectBase()
  })

  return {
    exportKind,
    exportNameBase,
    exportTargetCloud,
    exportTargetProduct,
    exportTargetVectorSet,
    exportChoices,
    exportTarget,
    setExportTarget,
    exportMeasurementScope,
    openMeasurementExport,
    measurementExportCrs,
    onExportRun,
    runExport,
    openCloudExport,
    openProductExport,
    downloadRasterOriginal,
    downloadImageOriginal,
    openVectorExport,
    openLines3dExport,
    openFootprintExport,
    exportContours,
    exportTerrain,
    exportClipped,
  }
}
