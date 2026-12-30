// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// External reference rasters: the index, height planes, sources and COGs.
import { trackPersistence, ignoreMissing } from '../persistence.js'
import { getSubDir, readBin, removeFileIn, unreadableName, writeBin, writeFileIn, writeJson } from './base.js'
import { checkNotHeld, loadGuarded } from './unreadable.js'

// ── External reference rasters ────────────────────────────────────────────────
// Imported georeferenced DEMs / orthophotos: evidence the user brought in, which
// the pipeline never overwrites. Same lazy shape as the depth-map planes, and
// for the same reason — a REMA tile is hundreds of MB, so eagerly loading it on
// project open would undo the dense memory budget.
//
// Metadata → external/index.json:
//   { version: 1, rasters: [RasterMeta] }   (RasterMeta incl. previewDataUrl)
// Pixel plane → external/{id}.bin, read only by ensureRasterLoaded(id).
// Original file → external/{id}.src, kept as the source of truth so
//   "Treat as DEM / orthophoto" can re-decode (a DEM plane is Float32, an ortho
//   plane is RGBA — the interpretations are NOT interchangeable in memory, so a
//   flip is a re-decode, not a relabel). Same arrangement as an ingested TIFF,
//   whose original stays in OPFS behind the derived display/compute blobs.

const INDEX_PATH = 'external/index.json'
const UNREADABLE_INDEX = unreadableName('index.json')

export async function saveExternalIndex(projectId, index) {
  return trackPersistence('saveExternalIndex:' + String(projectId), async () => {
    checkNotHeld(projectId, INDEX_PATH)
    const dir = await getSubDir(projectId, 'external')
    await writeJson(dir, 'index.json', index)
  })
}

// null when the project has none, or it is there but cannot be read (opfs/unreadable.js
// keeps it, and the rasters' files stay too: see pruneExternalPlanes).
export async function loadExternalIndex(projectId) {
  let dir
  try {
    dir = await getSubDir(projectId, 'external')
  } catch {
    return null
  }
  return loadGuarded(projectId, dir, 'external', 'index.json')
}

// Write one raster's plane. Does not detach `buffer` (matching saveDepthPlanes),
// so the caller's in-memory source stays usable straight after the import.
export async function saveExternalPlane(projectId, id, buffer) {
  return trackPersistence('saveExternalPlane:' + String(projectId) + ':' + String(id), async () => {
    const dir = await getSubDir(projectId, 'external')
    await writeBin(dir, `${id}.bin`, buffer)
  })
}

export async function loadExternalPlane(projectId, id) {
  try {
    const dir = await getSubDir(projectId, 'external')
    return await readBin(dir, `${id}.bin`)
  } catch {
    return null
  }
}

// Existence only — an ortho imported for tiled display has no plane by design,
// and reading hundreds of MB just to learn that one exists would undo lazy loading.
export async function hasExternalPlane(projectId, id) {
  try {
    await (await getSubDir(projectId, 'external')).getFileHandle(`${id}.bin`)
    return true
  } catch {
    return false
  }
}

export async function deleteExternalPlane(projectId, id) {
  return trackPersistence('deleteExternalPlane:' + String(projectId) + ':' + String(id), async () => {
    try {
      const dir = await getSubDir(projectId, 'external')
      await removeFileIn(dir, `${id}.bin`)
      await removeFileIn(dir, `${id}.src`)
      await removeFileIn(dir, `${id}.cog`)
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

// The original imported file, kept so a kind flip can re-decode.
export async function saveExternalSource(projectId, id, blob) {
  return trackPersistence('saveExternalSource:' + String(projectId) + ':' + String(id), async () => {
    const dir = await getSubDir(projectId, 'external')
    await writeFileIn(dir, `${id}.src`, blob)
  })
}

export async function saveExternalCog(projectId, id, blob) {
  return trackPersistence('saveExternalCog:' + String(projectId) + ':' + id, async () => {
    await writeFileIn(await getSubDir(projectId, 'external'), `${id}.cog`, blob)
  })
}
export async function loadExternalCog(projectId, id) {
  try {
    return await (await (await getSubDir(projectId, 'external')).getFileHandle(`${id}.cog`)).getFile()
  } catch {
    return null
  }
}

export async function loadExternalSource(projectId, id) {
  try {
    const dir = await getSubDir(projectId, 'external')
    const fh = await dir.getFileHandle(`${id}.src`)
    return await fh.getFile()
  } catch {
    return null
  }
}

// Drop every raster sidecar (plane + original) not in `keepIds`. While an index that
// could not be read lies beside them (UNREADABLE_INDEX), the rasters it lists are not in
// `keepIds` though they are the user's: nothing is dropped then.
export async function pruneExternalPlanes(projectId, keepIds) {
  return trackPersistence('pruneExternalPlanes:' + String(projectId), async () => {
    try {
      const dir = await getSubDir(projectId, 'external')
      const names = []
      for await (const name of dir.keys()) names.push(name)
      if (names.includes(UNREADABLE_INDEX)) return
      await removeSidecars(dir, names, keepIds)
    } catch (error) {
      ignoreMissing(error)
    }
  })
}

async function removeSidecars(dir, names, keepIds) {
  for (const name of names) {
    const m = name.match(/^(.+)\.(?:bin|src|cog)$/)
    if (m && !keepIds.has(m[1])) await removeFileIn(dir, name)
  }
}

export async function deleteExternalAll(projectId) {
  return trackPersistence('deleteExternalAll:' + String(projectId), async () => {
    checkNotHeld(projectId, INDEX_PATH)
    try {
      const dir = await getSubDir(projectId, 'external')
      const names = []
      for await (const name of dir.keys()) names.push(name)
      await removeFileIn(dir, 'index.json')
      await removeFileIn(dir, UNREADABLE_INDEX)
      await removeSidecars(dir, names, new Set())
    } catch (error) {
      ignoreMissing(error)
    }
  })
}
