// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The project's start and end for a script (window.websfm, useOperations.js): a new project,
// photos, ground control and calibration into it, results and the .websfm file out of it.
// The steps between are the operation registry's (core/operations.js). Each goes through the
// call its dialog makes, without the dialog.
import { findDuplicateFiles } from '../core/io/imageDuplicates.js'
import { looksLikeZipHead } from '../core/io/projectArchive.js'
import { parseScriptCalibration, parseScriptGcpFeatures, parseScriptGcps } from '../core/io/scriptImports.js'
import { readShapefile, shapefileParts } from '../core/io/vectorRead.js'
import { scriptExportSettings } from '../core/exportFormats.js'
import { readZipIndex, zipEntryBlob } from '../utils/zip.js'

const TYPES = ['aerial', 'object']
const SHAPEFILE_PART = /\.(shp|shx|dbf|prj|cpg)$/i
const no = (reason) => ({ ok: false, reason })

/**
 * `deps`, from App.vue: currentProjectId, currentCrs, images, sensors and gcps (refs),
 * busy() → true while a run holds the app, started (a promise: the app's start is over, its
 * project list read and its first dialog or project open), createProject({ name, sceneType, crs }),
 * addImages(files), suggestCrs() → the projected CRS where the photos are or null,
 * setCrs(code), addGcps, importSensors, readGeoPackageFile, saveProjectFile, runExport
 * (useExports), clouds, dem and ortho (refs), tapLog (useOperations.js).
 */
export function createScriptProject(deps) {
  const {
    currentProjectId,
    currentCrs = { value: 'EPSG:4326' },
    images,
    sensors = { value: [] },
    gcps = { value: [] },
    busy,
    started,
    createProject,
    addImages,
    suggestCrs,
    setCrs,
    addGcps,
    importSensors,
    readGeoPackageFile,
    saveProjectFile,
    runExport,
    tapLog,
  } = deps
  // The project whose CRS is still to be chosen from its photos' GPS positions.
  let choosesCrs = null

  // Every photo's metadata read, or found unreadable.
  const ingested = async () => {
    while (!images.value.every((im) => im.meta || im.previewFailed)) await new Promise((r) => setTimeout(r, 100))
  }

  return {
    /** An empty project, opened. Without `crs`, an aerial one takes the UTM zone of its first photos. */
    async newProject({ name = 'Project', type = 'aerial', crs = null } = {}) {
      await started
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      if (!TYPES.includes(type)) return no(`type is ${TYPES.join(' or ')}`)
      if (typeof name !== 'string' || !name.trim()) return no('name is a text')
      if (crs != null && !/^EPSG:\d+$/.test(crs)) return no('crs is a code such as "EPSG:32632"')
      const before = currentProjectId.value
      await createProject({ name: name.trim(), sceneType: type, crs: type === 'object' ? null : (crs ?? 'EPSG:4326') })
      const id = currentProjectId.value
      if (!id || id === before) return no('The project could not be created: read_log says why')
      choosesCrs = type === 'aerial' && !crs ? id : null
      return { ok: true, id }
    },

    /** Files (File objects) into the open project; one it already has is left out. */
    async addPhotos(files) {
      if (!currentProjectId.value) return no('No project is open')
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      const list = [...(files ?? [])]
      if (!list.length || !list.every((f) => f instanceof File)) return no('addPhotos takes a list of File objects')
      const had = findDuplicateFiles(list, images.value)
      const before = images.value.length
      const fresh = list.filter((f) => !had.has(f))
      if (fresh.length) await addImages(fresh)
      await ingested()
      let crs = null
      if (choosesCrs === currentProjectId.value) {
        crs = suggestCrs()?.code ?? null
        if (crs) {
          await setCrs(crs)
          choosesCrs = null
        }
      }
      return { ok: true, added: images.value.length - before, skipped: had.size, photos: images.value.length, crs }
    },

    /**
     * Import ground control points (and/or image marks) from a File or list of Files
     * (CSV/TSV/text, GeoJSON, GeoPackage, or Shapefile parts / .zip).
     */
    async importGcps(files, { crs = null } = {}) {
      if (!currentProjectId.value) return no('No project is open')
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      if (!addGcps) return no('GCP import is not available')
      if (crs != null && !/^EPSG:\d+$/i.test(crs)) return no('crs is a code such as "EPSG:32632"')
      const list = files instanceof File ? [files] : [...(files ?? [])]
      if (!list.length || !list.every((f) => f instanceof File)) return no('importGcps takes a File or list of Files')
      const crsCode = crs ? crs.toUpperCase() : null
      const projectCrs = currentCrs.value ?? 'EPSG:4326'
      const primary = list.find((f) => /\.shp$/i.test(f.name)) ?? list[0]

      let parsed
      try {
        const headBytes = new Uint8Array(await primary.slice(0, 16).arrayBuffer())
        const headText = new TextDecoder().decode(headBytes)
        if (/\.gpkg$/i.test(primary.name) || headText.startsWith('SQLite format 3')) {
          if (!readGeoPackageFile) return no('GeoPackage reader is not available')
          const { layers } = await readGeoPackageFile({ file: primary })
          if (!layers.length) return no('No vector layers found in the GeoPackage')
          const detected = layers[0].crs
          const features = layers.filter((l) => l.crs === detected).flatMap((l) => l.features)
          parsed = parseScriptGcpFeatures(features, detected, { crs: crsCode, projectCrs })
        } else if (SHAPEFILE_PART.test(primary.name) && list.some((f) => /\.shp$/i.test(f.name))) {
          const entries = {}
          for (const f of list) if (SHAPEFILE_PART.test(f.name)) entries[f.name] = new Uint8Array(await f.arrayBuffer())
          const read = readShapefile(shapefileParts(entries))
          parsed = parseScriptGcpFeatures(read.features, read.crs, { crs: crsCode, projectCrs })
        } else if (looksLikeZipHead(headBytes.subarray(0, 4))) {
          const index = await readZipIndex(primary)
          if (!index.some((e) => /\.shp$/i.test(e.name))) return no('The .zip file does not contain a Shapefile (.shp)')
          const entries = {}
          for (const e of index)
            if (SHAPEFILE_PART.test(e.name))
              entries[e.name] = new Uint8Array(await (await zipEntryBlob(primary, e)).arrayBuffer())
          const read = readShapefile(shapefileParts(entries))
          parsed = parseScriptGcpFeatures(read.features, read.crs, { crs: crsCode, projectCrs })
        } else {
          parsed = parseScriptGcps(primary.name, await primary.text(), { crs: crsCode, projectCrs })
        }
      } catch (err) {
        return no(`Could not read GCP file: ${err?.message ?? err}`)
      }
      if (parsed.error) return no(parsed.error)
      // If the project still awaits an automatic CRS from GPS-less photos and the GCP file
      // names a projected CRS, adopt it before transforming GCPs.
      if (choosesCrs === currentProjectId.value && parsed.sourceCrs && parsed.sourceCrs !== 'EPSG:4326') {
        await setCrs(parsed.sourceCrs)
        choosesCrs = null
      }
      const added = await addGcps(parsed.gcps, parsed.sourceCrs, {}, { rememberDefaults: false })
      if (!added) return no('No GCPs could be imported: read_log says why')
      return { ok: true, added, gcps: gcps.value.length, crs: parsed.sourceCrs }
    },

    /**
     * Import camera calibration from a File (CSV/TSV/text as Export ▸ Calibration writes,
     * or Metashape camera/calibration XML).
     */
    async importCalibration(file) {
      if (!currentProjectId.value) return no('No project is open')
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      if (!importSensors) return no('Calibration import is not available')
      if (!(file instanceof File)) return no('importCalibration takes a File object')
      let parsed
      try {
        parsed = parseScriptCalibration(file.name, await file.text(), sensors.value, images.value)
      } catch (err) {
        return no(`Could not read calibration file: ${err?.message ?? err}`)
      }
      if (parsed.error) return no(parsed.error)
      const res = await importSensors(parsed.items)
      return { ok: true, ...res, sensors: sensors.value.length }
    },

    /**
     * Save the whole open project as a `.websfm` file (downloaded by the browser).
     */
    async saveProject({ includeDerived = true } = {}) {
      if (!currentProjectId.value) return no('No project is open')
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      if (!saveProjectFile) return no('Project file export is not available')
      try {
        const res = await saveProjectFile({ includeDerived: includeDerived !== false })
        if (res?.cancelled) return no('Save cancelled')
        return { ok: true, fileName: res.fileName, bytes: res.archiveBytes }
      } catch (err) {
        return no(String(err?.message ?? err))
      }
    },

    /**
     * Write a result as Export does at its defaults: the newest cloud or mesh the steps
     * made, the main DEM or orthophoto. The browser downloads the file.
     */
    async exportResult(kind, { format = null } = {}) {
      const { settings, error } = scriptExportSettings(kind, format)
      if (error) return no(error)
      if (busy()) return no('Another run is in progress — wait for it, or cancel it')
      let id = null
      if (kind === 'cloud' || kind === 'mesh') {
        id = deps.clouds.value.findLast((c) => c.kind === (kind === 'mesh' ? 'mesh' : 'dense'))?.id
        if (!id) return no(kind === 'mesh' ? 'There is no mesh' : 'There is no dense cloud')
      } else if (kind === 'dem' || kind === 'ortho') {
        if (!deps[kind].value) return no(kind === 'dem' ? 'There is no DEM' : 'There is no orthophoto')
      } else if (!deps.clouds.value.some((c) => c.kind === 'sparse')) return no('There is no sparse model')
      const stop = tapLog()
      await runExport(kind, settings, id)
      const lines = stop().filter((e) => e.source === 'Export')
      const failed = lines.find((e) => e.level === 'error')
      if (failed) return no(failed.message)
      const done = lines.findLast((e) => e.level === 'success')
      return done ? { ok: true, message: done.message } : no(lines.at(-1)?.message ?? 'Nothing was written')
    },
  }
}
