// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The project's start and end for a script (window.websfm, useOperations.js): a new project,
// photos into it, a result out of it. The steps between are the operation registry's
// (core/operations.js). Each goes through the call its dialog makes, without the dialog.
import { findDuplicateFiles } from '../core/io/imageDuplicates.js'
import { scriptExportSettings } from '../core/exportFormats.js'

const TYPES = ['aerial', 'object']
const no = (reason) => ({ ok: false, reason })

/**
 * `deps`, from App.vue: currentProjectId and images (refs), busy() → true while a run holds
 * the app, createProject({ name, sceneType, crs }), addImages(files), suggestCrs() → the
 * projected CRS where the photos are or null, setCrs(code), runExport (useExports), clouds,
 * dem and ortho (refs), tapLog (useOperations.js).
 */
export function createScriptProject(deps) {
  const { currentProjectId, images, busy, createProject, addImages, suggestCrs, setCrs, runExport, tapLog } = deps
  // The project whose CRS is still to be chosen from its photos' GPS positions.
  let choosesCrs = null

  // Every photo's metadata read, or found unreadable.
  const ingested = async () => {
    while (!images.value.every((im) => im.meta || im.previewFailed)) await new Promise((r) => setTimeout(r, 100))
  }

  return {
    /** An empty project, opened. Without `crs`, an aerial one takes the UTM zone of its first photos. */
    async newProject({ name = 'Project', type = 'aerial', crs = null } = {}) {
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
