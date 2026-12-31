// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../core/i18n/msg.js'
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useModalsStore } from '../stores/useModalsStore.js'
import { useImagesStore } from '../stores/useImagesStore.js'
import { useGcpsStore } from '../stores/useGcpsStore.js'
import { useScaleBarsStore } from '../stores/useScaleBarsStore.js'
import { findDuplicateFiles } from '../core/io/imageDuplicates.js'
import { confirmDialog } from './useConfirmations.js'
import { parseGeoJson, looksLikeGeoJson, geoJsonToGcps, guessNameKey, classifyFeatures } from '../core/io/geojson.js'
import { readShapefile, shapefileParts } from '../core/io/vectorRead.js'
import { detectCameraMode } from '../core/io/cameraKind.js'
import { detectFileKind, isColmapFile } from '../core/io/importKind.js'
import { readMetashapeXml } from '../core/io/metashapeXml.js'
import { readMetashapeProject } from './metashapeProjectFiles.js'
import { makeNameResolver } from '../core/io/nameMatch.js'
import { useFeatureImport } from './useFeatureImport.js'
import { useReconstructionStore } from '../stores/useReconstructionStore.js'
import { parseFiducialObs } from '../core/io/fiducialObs.js'
import { parseFiducialMarks } from '../core/io/fiducialMarks.js'
import { sniffCloudFormat, looksLikeXyzText } from '../core/io/cloudImport.js'
import { looksLikeZipHead, isProjectArchiveName } from '../core/io/projectArchive.js'
import { applyImportTransform } from '../core/io/cloudImport.js'
import { parseCloudFile as parseCloudFileWorker, cancelRun, readGeoPackageFile } from '../workers/computeClient.js'
import { lasNeedsStreaming } from '../core/io/lasStream.js'
import { copcReadsInPlace, COPC_IN_PLACE_MIN_POINTS } from '../core/lod/copc.js'
import { unzipStore, readZipIndex, zipEntryBlob } from '../utils/zip.js'
import { peekArchiveManifest } from '../utils/projectFile.js'
import { isTiff, isGeoreferencedTiff, probeTiffGeoTags } from '../utils/tiff.js'
import { isVideoFile } from '../core/io/videoFrames.js'
import { extractVideoFrames } from '../utils/videoSource.js'
import { useLog } from './useLog.js'
import { showToast } from './useToasts.js'
import { pluralize } from '../core/textFormat.js'
import { render } from '../core/i18n/index.js'
import { t, txError } from './useI18n.js'

// The dropped/picked-file import funnel, lifted out of App.vue. It drives the
// import-related modals (all state lives in useModalsStore, pulled in here) and
// commits parsed data through the injected store actions. Injected deps:
//   addGcps, addFootprints, addLines, importSensors, addPoses — store actions
//   activateTab(id) — switch the active tab (to 'map' after a spatial import)
// `cameraPickMode` is returned so the Ribbon command dispatch (still in App.vue)
// can hint the file-picker mode before opening the hidden <input>.
export function useImportRouting({
  addGcps,
  addFootprints,
  addLines,
  importSensors,
  addPoses,
  addFiducialObs,
  addFiducialMarks,
  importColmap,
  openSfmProject,
  importCloud,
  importStreamedCloud = null,
  importCopcCloud = null,
  progress = null,
  importRaster,
  importProjectFile,
  addImages,
  // Asked before photos are added (useProjectLifecycle offerFolderBeforeImport): may move
  // the project to a folder first.
  beforeAddImages = null,
  activateTab,
  showGcps,
  showSensors,
  showPoses,
}) {
  const { importFeatureSet } = useFeatureImport()
  const {
    gcpImportOpen,
    gcpImportText,
    gcpImportName,
    gcpImportGeojson,
    gcpImportCrs,
    footprintImportOpen,
    footprintImportData,
    cameraImportOpen,
    metashapeImportData,
    cameraImportText,
    cameraImportName,
    cameraImportMode,
    importKindDeclared,
    importKindOpen,
    importKindFile,
    fiducialImportData,
    importCloudOpen,
    importCloudData,
    importRasterOpen,
    importRasterData,
    importVideoFile,
  } = storeToRefs(useModalsStore())
  const { log } = useLog()

  // A file that cannot even be read: log it and tell the user, the same way every
  // other failed import does — the console alone is invisible to them.
  // `what`: an id of toast.read (importFile, gpkg, video …); the log names it in English.
  function readFailed(what, file, err) {
    const name = file?.name ? `${file.name}: ` : ''
    log(`Could not read ${render(msg(`toast.read.${what}`))} — ${name}${err?.message ?? err}`, 'error', 'Import')
    showToast(msg('toast.readFailed', { what: msg(`toast.read.${what}`) }), {
      detail: `${name}${txError(err)}`,
      kind: 'error',
      ms: 6000,
    })
  }

  // A file read without trouble that holds nothing of what was asked for.
  function nothingIn(fileName, what, source = 'Import') {
    log(`${fileName}: ${render(what)}`, 'warn', source)
    showToast(msg('toast.nothingImported', { file: fileName }), { detail: what, kind: 'error', ms: 6000 })
  }

  // Text files past this size are routed by their head (see openDroppedImport).
  const LARGE_TEXT_BYTES = 64 * 1024 * 1024

  // sensor | pose | null, set before opening the file picker (by the command dispatch).
  const cameraPickMode = ref(null)

  // ── Import (GCPs / vector layers) ───────────────────────────────────────────────
  // A delimited text file is always GCPs. A GeoJSON file is routed by geometry:
  // point features → GCP import, polygon and line features → the layer import.
  // `declared` = the user already said this is a GCP file (a Ribbon command or
  // the kind chooser), so the modal shows a correction link instead of asking.
  // `siblings`: the files picked or dropped with it (a shapefile's .dbf, .prj and .cpg).
  async function openImportFile(file, { declared = false, siblings = [] } = {}) {
    if (!file) return
    importKindDeclared.value = declared
    if (await openVectorImport(file, siblings)) return
    let text
    try {
      text = await file.text()
    } catch (err) {
      readFailed('importFile', file, err)
      return
    }

    if (looksLikeGeoJson(file.name, text)) {
      routeFeatures(parseGeoJson(text), file.name)
      return
    }

    // Delimited-text GCP file.
    gcpImportGeojson.value = null
    gcpImportCrs.value = null
    gcpImportText.value = text
    gcpImportName.value = file.name
    gcpImportOpen.value = true
  }

  // Features classified by geometry (core/io/geojson.js classifyFeatures): polygons
  // and lines open the layer import, points the GCP import, both for a mixed file.
  // `sourceCrs` null: the file names none we know, so the dialog starts from the
  // project CRS.
  function routeFeatures(parsed, fileName) {
    if (parsed.kind === 'empty') {
      nothingIn(fileName, msg('toast.nothing.features'))
      return
    }
    if (parsed.hasPolygons || parsed.hasLines) {
      footprintImportData.value = {
        features: parsed.features,
        propertyKeys: parsed.propertyKeys,
        detectedCrs: parsed.sourceCrs,
        fileName,
      }
      footprintImportOpen.value = true
    }
    if (parsed.hasPoints) {
      const nameKey = guessNameKey(parsed.propertyKeys)
      gcpImportGeojson.value = geoJsonToGcps(parsed.features, nameKey)
      gcpImportCrs.value = parsed.sourceCrs
      gcpImportName.value = fileName
      gcpImportOpen.value = true
    }
  }

  const SHAPEFILE_PART = /\.(shp|shx|dbf|prj|cpg)$/i

  // A GeoPackage or a Shapefile (core/io/vectorRead.js), its features routed as a
  // GeoJSON file's are: a `.gpkg` (or any SQLite file); a `.shp` and the files beside
  // it; a `.zip` holding a shapefile. → true when the file was one (handled, or its
  // failure reported), false to route it otherwise.
  async function openVectorImport(file, siblings = []) {
    const all = siblings.includes(file) ? siblings : [file, ...siblings]
    let kind = null
    try {
      if (/\.gpkg$/i.test(file.name)) kind = 'gpkg'
      else if (SHAPEFILE_PART.test(file.name) && all.some((f) => /\.shp$/i.test(f.name))) kind = 'shp'
      else {
        const head = new TextDecoder().decode(await file.slice(0, 16).arrayBuffer())
        if (head.startsWith('SQLite format 3')) kind = 'gpkg'
        else if (looksLikeZipHead(new Uint8Array(await file.slice(0, 4).arrayBuffer())))
          kind = (await readZipIndex(file)).some((e) => /\.shp$/i.test(e.name)) ? 'zip' : null
      }
    } catch {
      return false
    }
    if (!kind) return false
    const t0 = performance.now()
    try {
      if (kind === 'gpkg') {
        const { layers } = await readGeoPackageFile({ file })
        if (!layers.length) {
          nothingIn(file.name, msg('toast.nothing.gpkg'))
          return true
        }
        // One import, one CRS: the layers in the first layer's CRS are joined.
        const crs = layers[0].crs
        const taken = layers.filter((l) => l.crs === crs)
        const features = taken.flatMap((l) => l.features)
        log(
          `${file.name}: ${pluralize(features.length, 'feature')} from ${pluralize(taken.length, 'layer')} ` +
            `(${taken.map((l) => `"${l.table}"`).join(', ')}) in ${crs ?? `an unrecognised CRS (${layers[0].srsName ?? 'unnamed'})`}`,
          'info',
          'Import',
        )
        const other = layers.filter((l) => l.crs !== crs)
        if (other.length)
          log(
            `${file.name}: ${pluralize(other.length, 'layer')} in another CRS left out ` +
              `(${other.map((l) => `"${l.table}" in ${l.crs ?? 'an unrecognised CRS'}`).join(', ')}): ` +
              'export them in one CRS to import them together',
            'warn',
            'Import',
          )
        const skipped = taken.reduce((n, l) => n + l.skipped, 0)
        if (skipped)
          log(
            `${file.name}: ${pluralize(skipped, 'geometry', 'geometries')} could not be read and were left out`,
            'warn',
            'Import',
          )
        if (!crs)
          log(`${file.name}: pick the coordinate system of its coordinates in the import dialog`, 'warn', 'Import')
        routeFeatures(classifyFeatures(features, crs), file.name)
        return true
      }
      const entries = {}
      if (kind === 'zip') {
        for (const e of await readZipIndex(file))
          if (SHAPEFILE_PART.test(e.name))
            entries[e.name] = new Uint8Array(await (await zipEntryBlob(file, e)).arrayBuffer())
      } else
        for (const f of all) if (SHAPEFILE_PART.test(f.name)) entries[f.name] = new Uint8Array(await f.arrayBuffer())
      const parts = shapefileParts(entries)
      const read = readShapefile(parts)
      const label = kind === 'zip' ? file.name : `${parts.base}.shp`
      log(
        `${label}: ${pluralize(read.features.length, 'feature')} in ` +
          `${read.crs ?? (read.wkt ? 'an unrecognised CRS' : 'no stated CRS (no .prj)')}` +
          `${parts.dbf ? '' : '; no .dbf, so the features have no attributes'} (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
        'info',
        'Import',
      )
      if (!read.crs)
        log(`${label}: pick the coordinate system of its coordinates in the import dialog`, 'warn', 'Import')
      routeFeatures(classifyFeatures(read.features, read.crs), parts.base)
    } catch (err) {
      readFailed(kind === 'gpkg' ? 'gpkg' : 'shapefile', file, err)
    }
    return true
  }

  // Sidebar drag-and-drop has no declared intent, so classify the dropped file and
  // route it: GCPs/footprints → GCP importer, poses/intrinsics → camera importer,
  // and anything ambiguous (a bare name + X/Y/Z list) → a small chooser.
  async function openDroppedImport(file, siblings = []) {
    if (!file) return
    // A video becomes images (Import ▸ Video's frame selection), never text or a cloud.
    if (isVideoFile(file)) {
      openVideoImport(file)
      return
    }
    // A `.websfm` project file is a whole *project*, not data to merge into the
    // open one, so it is checked first and short-circuits every other route. The
    // gate is magic bytes + a manifest peek, never the extension alone: a COLMAP
    // model also arrives as a `.zip`, and the manifest is what tells them apart.
    if (importProjectFile && (await isProjectArchive(file))) {
      await importProjectFile(file)
      return
    }
    // A GeoPackage or Shapefile: points and polygons, as a GeoJSON file.
    if (await openVectorImport(file, siblings)) return
    // A TIFF that reached the non-image path (no `image/tiff` MIME type, e.g. a
    // bare `.tif` from some file managers) still has to be checked for geokeys
    // before anything tries to decode it as text.
    if (importRaster && isTiff(file)) {
      if (await isGeoreferencedTiff(file)) {
        await openRasterImport(file)
        return
      }
      if (addImages) {
        addImages([file])
        return
      } // a plain TIFF is a source photo
    }
    // Binary cloud formats (PLY/LAS) must be sniffed by magic bytes BEFORE any
    // text decode — decoding a 500 MB LAS as a string would blow up. Peek the head.
    try {
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
      const fmt = sniffCloudFormat(head, file.name)
      if (fmt === 'ply' || fmt === 'las') {
        openCloudImport(file)
        return
      }
    } catch {
      /* fall through to text routing */
    }
    // A large text file is sniffed from its head alone: a multi-GB .xyz must reach
    // the streaming cloud reader without ever becoming one string here. GCP / pose /
    // GeoJSON files are small, so everything else keeps the whole-text detection.
    if (file.size > LARGE_TEXT_BYTES && !isColmapFile(file.name)) {
      try {
        if (looksLikeXyzText(await headText(file))) {
          openCloudImport(file)
          return
        }
      } catch {
        /* fall through */
      }
    }

    let text
    try {
      text = await file.text()
    } catch (err) {
      readFailed('dropped', file, err)
      return
    }
    routeImport(file, detectFileKind(text, file.name).kind)
  }

  // The first ~1 MiB as text, cut at the last complete line.
  async function headText(file) {
    const text = new TextDecoder().decode(await file.slice(0, 1024 * 1024).arrayBuffer())
    const nl = text.lastIndexOf('\n')
    return nl > 0 ? text.slice(0, nl) : text
  }

  // Cheap two-step: ZIP magic (4 bytes) then, only for a zip, the manifest peek
  // (a few kB). Never text-decodes, never reads the whole file.
  async function isProjectArchive(file) {
    try {
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
      if (!looksLikeZipHead(head)) return false
      if (isProjectArchiveName(file.name)) return true
      const manifest = await peekArchiveManifest(file)
      return !!manifest
    } catch {
      return false
    }
  }

  function routeImport(file, kind, { declared = false } = {}) {
    if (kind === 'pose' || kind === 'sensor') openCameraImport(file, kind, { declared })
    else if (kind === 'gcp' || kind === 'footprint') openImportFile(file, { declared })
    else if (kind === 'fiducialObs') openFiducialObsImport(file)
    else if (kind === 'fiducialMarks') openFiducialMarksImport(file)
    else if (kind === 'colmap') openColmapImport([file])
    else if (kind === 'metashape') openMetashapeImport(file)
    else if (kind === 'cloud') openCloudImport(file)
    else {
      importKindFile.value = file
      importKindOpen.value = true
    }
  }

  // ── Import (georeferenced reference raster) ─────────────────────────────────
  //
  // ⚠ The routing conflict this solves: `useImagesStore` ingests ANY TIFF as a
  // source image, and a dropped `.tif` arrives with type `image/tiff`, so it
  // lands in the image path before any importer sees it. Every dropped/picked
  // image batch therefore gets forked here FIRST: a TIFF carrying GeoTIFF
  // geolocation tags is a reference raster, not a source photo. Aerial scans
  // carry none, or placeholder tags that only relabel the pixel grid
  // (`isDegenerateGeoTransform`), so the split is clean in practice — and when it
  // isn't, the import modal offers "…or import as source image" as the escape hatch.
  //
  // Header-only, so the whole batch is sorted before anything is imported: a
  // photo never waits behind a raster's full parse (about 10 s for a 100 MP scan),
  // which in a mixed batch made the photos look as if they had gone to Reference
  // Data too. Returns { photos, rasters }.
  async function forkGeoreferencedRasters(files) {
    const photos = []
    const rasters = []
    for (const file of [...(files || [])]) {
      if (importRaster && isTiff(file)) {
        const probe = await probeTiffGeoTags(file)
        if (probe.georeferenced) {
          rasters.push(file)
          continue
        }
        // Not georeferenced ⇒ source photo. Say so, with the tags that were
        // missing: this is the branch that surprises people (a GeoTIFF written
        // without a pixel scale, or one geotiff.js can't parse, becomes a very
        // confused source image), and the sidebar's "Convert to reference
        // data…" is the manual override for exactly this line.
        log(
          `${file.name}: ${
            probe.degenerate
              ? 'placeholder GeoTIFF tags (unit-scale pixel grid with a corner at 0,0, no CRS) — not georeferencing'
              : 'no GeoTIFF geolocation tags'
          }` +
            `${probe.error ? ` (header unreadable: ${probe.error})` : ''}` +
            ` [tiepoint ${probe.hasTiepoint ? 'yes' : 'no'},` +
            ` pixelscale ${probe.hasPixelScale ? 'yes' : 'no'},` +
            ` transformation ${probe.hasTransformation ? 'yes' : 'no'},` +
            ` crs ${probe.hasCrs ? 'yes' : 'no'}]` +
            ' — ingesting as a source image',
          'info',
          'Import',
        )
      }
      photos.push(file)
    }
    if (photos.length && rasters.length)
      log(
        `Sorted the batch: ${pluralize(photos.length, 'source image')}, ` +
          `${pluralize(rasters.length, 'georeferenced raster')} to Reference Data`,
        'info',
        'Import',
      )
    return { photos, rasters }
  }

  // Dropped/picked image batch: fork the reference rasters out, ingest the rest.
  // The photos and the rasters go in side by side; the rasters one at a time, as
  // each may open the import dialog.
  async function addImagesRouted(files) {
    const { photos, rasters } = await forkGeoreferencedRasters(files)
    const importRasters = async () => {
      for (const file of rasters) await openRasterImport(file)
    }
    await Promise.all([addPhotosRouted(photos), importRasters()])
  }

  // Files already in the project (same name and size, see imageDuplicates.js) are
  // asked about once per batch: skipped by default, or added as separate images.
  async function addPhotosRouted(photos) {
    if (!photos.length || !addImages) return
    const add = async (list, ...rest) => {
      await beforeAddImages?.(list)
      return addImages(list, ...rest)
    }
    const dups = findDuplicateFiles(photos, useImagesStore().images)
    if (!dups.size) {
      await add(photos)
      return
    }
    const names = [...dups].map((f) => f.name)
    const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')
    const which = dups.size < photos.length ? 'some' : dups.size === 1 ? 'one' : 'all'
    const addAnyway = await confirmDialog({
      title: t('ask.duplicates.title'),
      message: t(`ask.duplicates.${which}`, {
        dups: dups.size,
        n: photos.length,
        shown:
          names.length > 3
            ? msg('ask.duplicates.more', { list: names.slice(0, 3).join(', '), n: names.length - 3 })
            : shown,
      }),
      confirmLabel: t('ask.duplicates.confirm'),
      cancelLabel: t('ask.duplicates.cancel'),
      danger: false,
    })
    if (addAnyway) {
      log(`Adding ${pluralize(dups.size, 'duplicate image')} as separate images`, 'warn', 'Images')
      await add(photos, null, { allowDuplicates: true })
      return
    }
    log(`Skipped ${pluralize(dups.size, 'duplicate image')} (same name and size): ${shown}`, 'warn', 'Images')
    const rest = photos.filter((f) => !dups.has(f))
    if (rest.length) await add(rest)
  }

  // Decode + classify off-thread, then either commit straight away (the sniff
  // was decisive) or open the modal pre-selected to the guess.
  //
  // Confidence gating differs deliberately from `importKind.js`, which always
  // routes ambiguity to a modal: here a `high` verdict imports directly and
  // logs its reasons. That is only safe because the kind stays editable
  // afterwards ("Treat as DEM / orthophoto" on the Reference Data row) — without
  // that escape hatch a silent misclassification would be a delete-and-reimport.
  //
  // `alwaysConfirm` overrides that gating for the manual "Convert to reference
  // data…" path: the auto-sniff already declined that file once, so its verdict
  // has not earned a silent import however confident it sounds.
  //
  // Returns the raster record (null if the parse failed), so a caller that is
  // *moving* a file into reference data can tell whether the move succeeded
  // before deleting the source.
  async function openRasterImport(file, { forceKind = null, alwaysConfirm = false } = {}) {
    if (!file || !importRaster) return null
    const record = await importRaster(file, { forceKind })
    if (!record) return null

    if (alwaysConfirm || (!forceKind && record.classification?.confidence === 'low')) {
      // Ambiguous (a 1-band int16/uint16 resolved only by histogram, or by
      // filename alone) — show the user what it guessed and why, and let them
      // correct it before they build anything on top of it.
      importRasterData.value = { raster: record, fileName: file.name }
      importRasterOpen.value = true
    }
    activateTab('map')
    return record
  }

  function onRasterPick(event) {
    const file = event.target.files?.[0]
    if (file) openRasterImport(file)
    event.target.value = ''
  }

  // ── Import (video → frames as images) ───────────────────────────────────────
  // The dialog (ImportVideoModal) opens the video, scans it in the automatic mode and
  // plans the frame times; Extract lands here. Frames are encoded one at a time and
  // written to the project in small batches (utils/videoSource.js), so a long video
  // never holds its frames in memory.
  function openVideoImport(file) {
    if (!file || !addImages) return
    importVideoFile.value = file
  }

  function onVideoPick(event) {
    openVideoImport(event.target.files?.[0])
    event.target.value = ''
  }

  async function onVideoImport({ file, times, duration, fps, settings }) {
    importVideoFile.value = null
    if (!file || !times?.length || !addImages) return
    const how =
      settings.mode === 'auto'
        ? `automatic: ${settings.overlap} % overlap, at most ${settings.maxFrames}, blurry below ${settings.minSharpness} × nearby median`
        : `every ${settings.every} ${settings.unit}${settings.unit === 'frames' ? ` at ${fps ?? '30 (assumed)'} fps` : ''}`
    log(
      `Video import: ${file.name} — extracting ${pluralize(times.length, 'frame')} (${how}) as ` +
        `${settings.format === 'png' ? 'PNG' : `JPEG q${settings.jpegQuality}`}` +
        `${settings.maxDim > 0 ? `, long side ≤ ${settings.maxDim} px` : ', full size'}`,
      'info',
      'Import',
    )
    progress?.open(msg('progress.title.videoFrames'), times.length, null, { unit: 'frames' })
    let result = null
    try {
      result = await extractVideoFrames({
        file,
        times,
        duration,
        fps,
        settings,
        addImages,
        onProgress: (done, total, name) => progress?.report(done, total, name),
        shouldCancel: () => !!progress?.aborted?.value,
      })
    } catch (err) {
      readFailed('video', file, err)
    } finally {
      await progress?.close(!!result && !result.cancelled)
    }
    if (!result) return
    log(
      `Video import: ${result.added} of ${pluralize(times.length, 'frame')} from ${file.name} added` +
        `${result.cancelled ? ' (cancelled)' : ''}`,
      result.cancelled ? 'info' : 'success',
      'Import',
    )
    if (result.added) {
      showToast(msg('toast.framesAdded', { n: result.added, file: file.name }), {
        detail: msg('toast.framesDetail'),
      })
    }
  }

  // ── Import (point cloud / mesh) ─────────────────────────────────────────────
  // Parse the file off the main thread (the parseCloud worker op), then open the
  // settings modal with the parsed cloud + stats. The File goes to the worker as a
  // handle and is read there in slices (text formats stream), so this thread never
  // holds its bytes; the parsed buffers are transferred back.
  async function openCloudImport(file) {
    if (!file || !importCloud) return
    // A LAS/LAZ too large to hold in memory is streamed into a level-of-detail octree
    // instead (core/io/lasStream.js); the dialog's transforms need resident points.
    // A large COPC file is an octree already: read in place, never decoded whole.
    const route = importStreamedCloud || importCopcCloud ? await lasRoute(file) : null
    const importer = route === 'copc' ? importCopcCloud : route === 'stream' ? importStreamedCloud : null
    if (importer) {
      progress?.open(msg('progress.title.importCloud'), 100, () => cancelRun('import cancelled'))
      const cloud = await importer(file, progress?.report)
      await progress?.close()
      if (cloud) activateTab('viewer')
      return
    }
    try {
      const { parsed, stats } = await parseCloudFileWorker(file, {
        onLog: (m, l, c) => log(m, l, c ?? 'Import'),
      })
      importCloudData.value = { parsed, stats, fileName: file.name }
      importCloudOpen.value = true
    } catch (err) {
      readFailed('cloud', file, err)
    }
  }

  // 'copc' (read in place), 'stream' (into an octree) or null (into memory).
  async function lasRoute(file) {
    const head = new Uint8Array(await file.slice(0, Math.min(file.size, 1 << 16)).arrayBuffer())
    if (head.length < 100 || String.fromCharCode(head[0], head[1], head[2], head[3]) !== 'LASF') return null
    const offsetToPoints = new DataView(head.buffer).getUint32(96, true)
    const full =
      offsetToPoints > head.length
        ? new Uint8Array(await file.slice(0, Math.min(file.size, offsetToPoints)).arrayBuffer())
        : head
    const stream = lasNeedsStreaming(full, file.size) === true
    if (importCopcCloud && copcReadsInPlace(full, { minPoints: stream ? 0 : COPC_IN_PLACE_MIN_POINTS })) return 'copc'
    return stream && importStreamedCloud ? 'stream' : null
  }

  // User confirmed the cloud-import settings: apply the transform + commit.
  function onCloudImport(settings) {
    const data = importCloudData.value
    importCloudOpen.value = false
    importCloudData.value = null
    if (!data) return
    const transformed = applyImportTransform(data.parsed, { ...settings, onLog: (m, l, c) => log(m, l, c ?? 'Import') })
    if (importCloud(transformed, data.fileName)) activateTab('viewer')
  }

  function onCloudPick(event) {
    const file = event.target.files?.[0]
    if (file) openCloudImport(file)
    event.target.value = ''
  }

  // COLMAP sparse model — a file *set*, so accept either a `.zip` or the loose
  // `cameras.{txt,bin}` / `images.{txt,bin}` / `points3D.{txt,bin}`
  // (case-insensitive, path-stripped). Text entries carry strings, binary entries
  // carry Uint8Array — the store's importColmapModel picks the parser by key
  // suffix. A model must not mix text + binary of the same table; the binary
  // variant wins when both appear (unlikely; a defensive tie-break).
  const COLMAP_CANON = {
    'cameras.txt': 'cameras.txt',
    'images.txt': 'images.txt',
    'points3d.txt': 'points3D.txt',
    'cameras.bin': 'cameras.bin',
    'images.bin': 'images.bin',
    'points3d.bin': 'points3D.bin',
  }
  async function openColmapImport(fileList) {
    const files = [...(fileList || [])]
    if (openSfmProject) {
      await openSfmProject(files)
      return
    }
    if (!files.length || !importColmap) return
    const model = {}
    try {
      const zip = files.find((f) => /\.zip$/i.test(f.name))
      // Every entry stays bytes: parseColmapModel decodes a .txt a slice at a time,
      // so a large images.txt never becomes one string.
      const add = (name, data) => {
        const key = COLMAP_CANON[String(name).split(/[\\/]/).pop().toLowerCase()]
        if (!key) return
        model[key] = typeof data === 'string' ? data : new Uint8Array(data)
      }
      if (zip) {
        for (const e of unzipStore(new Uint8Array(await zip.arrayBuffer()))) add(e.name, e.data)
      } else {
        for (const f of files) if (isColmapFile(f.name)) add(f.name, await f.arrayBuffer())
      }
    } catch (err) {
      readFailed('colmap', null, err)
      return
    }
    if (importColmap(model)) activateTab('viewer')
  }

  // Fiducial-mark pixel observations (F4) commit directly — a row is (image,
  // fiducial, px, py) matched to an image by name, no CRS or column ambiguity
  // that would need a modal.
  async function openFiducialObsImport(file) {
    if (!file || !addFiducialObs) return
    let text
    try {
      text = await file.text()
    } catch (err) {
      readFailed('fiducial', file, err)
      return
    }
    const { rows, layout } = parseFiducialObs(text)
    if (!rows.length) {
      nothingIn(file.name, msg('toast.nothing.imageMarks'), 'Fiducials')
      return
    }
    fiducialImportData.value = { kind: 'image', fileName: file.name, rows, layout }
  }

  // Camera fiducial marks (a film camera's certificate, mm): rows group by sensor
  // label; the preview proposes a sensor per group (planFiducialMarkTargets).
  async function openFiducialMarksImport(file) {
    if (!file || !addFiducialMarks) return
    let text
    try {
      text = await file.text()
    } catch (err) {
      readFailed('fiducial', file, err)
      return
    }
    const { groups } = parseFiducialMarks(text)
    if (!groups.length) {
      nothingIn(file.name, msg('toast.nothing.cameraMarks'), 'Sensors')
      return
    }
    fiducialImportData.value = { kind: 'camera', fileName: file.name, groups }
  }

  // The fiducial preview's Import: apply what it showed.
  function onFiducialImport(payload) {
    fiducialImportData.value = null
    if (payload.kind === 'image') addFiducialObs(payload.rows)
    else if (addFiducialMarks(payload.groups, payload.targetIds)) showSensors?.()
  }

  // User answered the "what is this file?" chooser.
  function onImportKindChosen(kind) {
    const file = importKindFile.value
    importKindOpen.value = false
    importKindFile.value = null
    if (file) routeImport(file, kind, { declared: true })
  }

  // User re-classified the file from inside an open import modal ("Import as …").
  function onImportSwitchKind({ kind, rawText, fileName }) {
    gcpImportOpen.value = false
    cameraImportOpen.value = false
    importKindDeclared.value = true // the correction itself is a declaration
    if (kind === 'gcp') {
      gcpImportGeojson.value = null
      gcpImportCrs.value = null
      gcpImportText.value = rawText
      gcpImportName.value = fileName
      gcpImportOpen.value = true
    } else {
      cameraImportText.value = rawText
      cameraImportName.value = fileName
      cameraImportMode.value = kind // 'pose' | 'sensor'
      cameraImportOpen.value = true
    }
  }

  // `problems`: lines of a GCP list that were not read (core/io/odmGcp.js).
  async function onGcpImport({
    gcps: parsed,
    sourceCrs,
    defaultAccuracies,
    accuracySettings,
    defaultImageAccuracies,
    problems = [],
  }) {
    gcpImportOpen.value = false
    gcpImportGeojson.value = null
    if (problems.length) {
      log(
        `GCP list: ${pluralize(problems.length, 'line')} not read (line ${problems.map((p) => p.line).join(', ')})`,
        'warn',
        'Georeferencing',
      )
      for (const p of problems) log(`Line ${p.line} (${p.code}): ${p.text}`, 'debug', 'Georeferencing')
    }
    // These marks name photos as a file does.
    const settings = { ...accuracySettings, fileNames: true }
    await addGcps(parsed, sourceCrs, defaultAccuracies, settings, defaultImageAccuracies)
    activateTab('map')
    // Marks that wait for their photo ask first, in a dialog the table would cover.
    if (!useGcpsStore().pendingMarks.length) showGcps?.()
  }

  // The layer import (FootprintImportModal): a polygon layer and a line layer, as the
  // file holds them, named after the file; with both, the line layer says so.
  async function onFootprintImport({ footprints: parsed, lines = [], sourceCrs, name }) {
    footprintImportOpen.value = false
    footprintImportData.value = null
    // Name the imported set after the file (strip extension) so the sidebar row
    // is recognisable; the store falls back to a generic label if absent.
    const setName = name ? name.replace(/\.[^.]+$/, '') : undefined
    const lineName = setName && parsed.length ? `${setName} (lines)` : setName
    if (lines.length) await addLines(lines, sourceCrs, lineName, { closing: !parsed.length })
    if (parsed.length) await addFootprints(parsed, sourceCrs, setName)
    activateTab('map')
  }

  function onGcpPick(event) {
    const files = [...(event.target.files ?? [])]
    // A shapefile is picked with its .dbf, .prj and .cpg: the .shp leads.
    const file = files.find((f) => /\.shp$/i.test(f.name)) ?? files[0]
    if (file) openImportFile(file, { declared: true, siblings: files }) // Ribbon ▸ Import ▸ GCP File
    event.target.value = ''
  }

  // ── Import (camera intrinsics / extrinsics) ──────────────────────────────────────
  // A delimited camera file opens the import modal in the sniffed mode (sensor vs
  // pose); `forceMode` lets the Ribbon's two commands hint a default.
  async function openCameraImport(file, forceMode = null, { declared = false } = {}) {
    if (!file) return
    importKindDeclared.value = declared
    let text
    try {
      text = await file.text()
    } catch (err) {
      readFailed('camera', file, err)
      return
    }
    cameraImportText.value = text
    cameraImportName.value = file.name
    cameraImportMode.value = forceMode || detectCameraMode(text)
    cameraImportOpen.value = true
  }

  async function onCameraImport(payload) {
    cameraImportOpen.value = false
    if (payload.mode === 'sensor') {
      await importSensors(payload.items)
      showSensors?.()
    } else {
      await addPoses(payload.poses, payload.sourceCrs, { heightUnit: payload.heightUnit, northRef: payload.northRef })
      activateTab('map')
      showPoses?.()
    }
  }

  // ── Import (Metashape cameras and markers XML) ────────────────────────────────
  async function openMetashapeImport(file) {
    if (!file) return
    let doc
    try {
      doc = readMetashapeXml(await file.text())
    } catch (err) {
      readFailed('metashape', file, err)
      return
    }
    metashapeImportData.value = { fileName: file.name, doc }
  }

  // ── Import (a whole Metashape project: .psz, or a .psx folder) ───────────────
  async function openMetashapeProject(files) {
    const list = [...(files || [])]
    if (!list.length) return
    const name = list.find((f) => /\.ps[xz]$/i.test(f.name))?.name ?? 'the Metashape project'
    log(`Metashape import: reading ${name}…`, 'info', 'Import')
    try {
      metashapeImportData.value = await readMetashapeProject(list)
    } catch (err) {
      readFailed('metashape', { name }, err)
    }
  }

  // A project's tie points (keypoints and matches), sparse model and mesh
  // (core/io/metashapeProject.js), after the XML parts.
  async function importMetashapeProjectParts({ features, model, mesh }) {
    if (features) {
      const resolve = makeNameResolver(useImagesStore().images, { key: 'uuid' })
      const uuidOf = new Map(features.keypoints.map((k) => [k.label, resolve(k.label)]))
      const keypoints = new Map()
      for (const k of features.keypoints) {
        const uuid = uuidOf.get(k.label)
        if (uuid) keypoints.set(uuid, { x: k.x, y: k.y, scale: k.scale })
      }
      const pairs = features.pairs
        .map((p) => ({ uuidA: uuidOf.get(p.a), uuidB: uuidOf.get(p.b), idx: p.idx }))
        .filter((p) => p.uuidA && p.uuidB)
      await importFeatureSet(
        { keypoints, pairs },
        {
          keypoints: true,
          matches: true,
          verify: !!features.verify,
          source: 'metashape',
          label: 'Metashape import',
        },
      )
    }
    if (model) useReconstructionStore().importInteropModel(model)
    if (mesh) importCloud(mesh, 'Metashape mesh')
    if (model || mesh) activateTab('viewer')
  }

  // The dialog's Import: each part through the importer it would take on its own.
  async function onMetashapeImport({ sensorItems, poses, gcps, scaleBars = [], crs, verticalDatum, project = null }) {
    metashapeImportData.value = null
    if (sensorItems.length) await importSensors(sensorItems)
    if (poses.length) await addPoses(poses, crs)
    if (gcps.length)
      await addGcps(gcps, crs, {}, { convention: '1sigma', unit: 'metres', verticalDatum, rememberDefaults: false }, {})
    if (scaleBars.length) addMetashapeScaleBars(scaleBars)
    if (project) await importMetashapeProjectParts(project)
    if ((poses.length || gcps.length) && !project?.model && !project?.mesh) activateTab('map')
    if (gcps.length) showGcps?.()
    else if (poses.length) showPoses?.()
    else if (sensorItems.length) showSensors?.()
  }

  // Scale bars from Metashape (core/io/metashapeXml.js): endpoints by GCP or photo name,
  // found among the project's GCPs (the import's included) and photos.
  function addMetashapeScaleBars(list) {
    const gcpsStore = useGcpsStore(),
      bars = useScaleBarsStore()
    const imagesStore = useImagesStore()
    const find = (e) => {
      const id =
        e.kind === 'marker'
          ? gcpsStore.gcps.findLast((g) => g.name === e.name)?.id
          : imagesStore.images.find((im) => im.name === e.name)?.id
      return id ? { kind: e.kind, id } : null
    }
    const missed = []
    for (const sb of list) {
      const a = find(sb.a),
        b = find(sb.b)
      if (!a || !b) {
        missed.push(sb.name)
        continue
      }
      const id = bars.addBar({ a, b, knownDistance: sb.distanceM, unit: 'm', accuracy: sb.accuracyM, name: sb.name })
      if (!sb.enabled) bars.setBarEnabled(id, false)
    }
    if (missed.length)
      log(
        `Metashape import: scale bars ${missed.join(', ')} left out (an endpoint is not in the project)`,
        'warn',
        'Georeferencing',
      )
  }

  function onMetashapePick(event) {
    openMetashapeImport(event.target.files?.[0])
    event.target.value = ''
  }

  function onCameraPick(event) {
    const file = event.target.files?.[0]
    // The Ribbon's two camera commands set `cameraPickMode` before opening the
    // picker — that IS the declaration; a mode-less pick is still a sniff.
    if (file) openCameraImport(file, cameraPickMode.value, { declared: !!cameraPickMode.value })
    event.target.value = ''
  }

  // Ribbon ▸ Import ▸ Image / Camera Fiducials: the command is the declaration.
  function onFiducialObsPick(event) {
    openFiducialObsImport(event.target.files?.[0])
    event.target.value = ''
  }

  function onFiducialMarksPick(event) {
    openFiducialMarksImport(event.target.files?.[0])
    event.target.value = ''
  }

  function onColmapPick(event) {
    openColmapImport(event.target.files)
    event.target.value = ''
  }

  return {
    cameraPickMode,
    openImportFile,
    openDroppedImport,
    routeImport,
    isProjectArchive,
    openFiducialObsImport,
    openFiducialMarksImport,
    openColmapImport,
    openCloudImport,
    onCloudImport,
    onCloudPick,
    openRasterImport,
    onRasterPick,
    forkGeoreferencedRasters,
    addImagesRouted,
    openVideoImport,
    onVideoPick,
    onVideoImport,
    onImportKindChosen,
    onImportSwitchKind,
    openCameraImport,
    onCameraImport,
    onMetashapeImport,
    onMetashapePick,
    openMetashapeProject,
    onGcpImport,
    onFootprintImport,
    onFiducialImport,
    onGcpPick,
    onCameraPick,
    onColmapPick,
    onFiducialObsPick,
    onFiducialMarksPick,
  }
}
