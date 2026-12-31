// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Storage availability, the project index, app-level JSON, project records, the
// whole-project walk, binary documents and directory-handle utilities.
import { trackPersistence, persistenceLock, ignoreMissing } from '../persistence.js'
import {
  getProjectDir,
  getRoot,
  isStorageFull,
  projectRoots,
  readJson,
  readJsonDocument,
  readJsonStrict,
  removeFileIn,
  writeFileIn,
  writeJson,
} from './base.js'
import { deleteProducts } from './products.js'
import { PROJECT_FORMAT_VERSION } from '../../core/projectFormat.js'

// ── Availability ─────────────────────────────────────────────────────────────

export async function isAvailable() {
  try {
    await navigator.storage.getDirectory()
    return true
  } catch {
    return false
  }
}

export async function requestDurable() {
  return navigator.storage.persist()
}

// OPFS defaults to *best-effort* storage: the browser is free to evict the whole
// origin under disk pressure, taking a project's images, matches and depth maps
// with it — and a blob: URL held across a long run then fails with
// ERR_FILE_NOT_FOUND rather than reporting anything. Requesting persistence
// promotes the bucket so nothing is evicted without the user asking.
//
// Called on project create/open (opening a project is the point at which the user
// has committed to storing data), and memoized: the answer cannot change without
// a user action, Chromium decides it silently from engagement heuristics, and
// Firefox *prompts* — re-asking every project switch would re-prompt.
let durableRequest = null
export function ensureDurableStorage() {
  durableRequest ??= (async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return { supported: false, durable: false }
    try {
      // persisted() first: a granted bucket must not be re-requested (Firefox
      // treats persist() as a permission request and would prompt again).
      if (await navigator.storage.persisted()) return { supported: true, durable: true, alreadyGranted: true }
      return { supported: true, durable: await navigator.storage.persist() }
    } catch (err) {
      return { supported: true, durable: false, error: err?.message ?? String(err) }
    }
  })()
  return durableRequest
}

export async function getQuota() {
  return navigator.storage.estimate()
}

// ── Index (project list) ──────────────────────────────────────────────────────

// The list, or null when there is none yet. One that is there but cannot be read just now
// (held by another program) throws: taken for missing, the next save would write a list
// without the projects. One whose content is damaged is set aside and answers
// { damaged: true, error, keptAs }, so the caller can go on from what it knows.
export async function readIndex() {
  const root = await getRoot()
  const { data, error, keptAs } = await readJsonDocument(root, 'index.json')
  if (!error) return data
  if (!keptAs) throw new Error(`the project list could not be read: ${error?.message ?? error}`, { cause: error })
  return { damaged: true, error, keptAs }
}

/**
 * The projects in browser storage by their own project.json, for a list that was lost:
 * [{ id, data }]. One without a readable project.json is left out.
 */
export async function listStoredProjects() {
  const root = await getRoot()
  let projects
  try {
    projects = await root.getDirectoryHandle('projects')
  } catch (error) {
    ignoreMissing(error)
    return []
  }
  const ids = []
  for await (const [name, handle] of projects.entries()) if (handle.kind === 'directory') ids.push(name)
  const out = []
  for (const id of ids) {
    const data = await readJson(await projects.getDirectoryHandle(id), 'project.json')
    if (data && typeof data === 'object') out.push({ id, data })
  }
  return out
}

// The project store tracks the complete locked read/merge/write transaction.
// Retrying a bare index snapshot would overwrite edits from another tab.
// On a full storage the list could not say that a project was deleted or moved to a folder,
// the ways out of it: INDEX_RESERVE is a file that gives up its room then.
const INDEX_RESERVE = 'index.reserve'
const RESERVE_BYTES = 64 * 1024
export async function writeIndex(data) {
  const root = await getRoot()
  try {
    await writeJson(root, 'index.json', data)
  } catch (error) {
    if (!isStorageFull(error) || !(await removeReserve(root))) throw error
    await writeJson(root, 'index.json', data)
  }
  await keepReserve(root, 2 * JSON.stringify(data).length)
}
const removeReserve = (root) =>
  root.removeEntry(INDEX_RESERVE).then(
    () => true,
    () => false,
  )
async function keepReserve(root, bytes) {
  const size = Math.max(RESERVE_BYTES, bytes)
  try {
    const held = await root.getFileHandle(INDEX_RESERVE).then(
      async (fh) => (await fh.getFile()).size,
      () => 0,
    )
    if (held < size) await writeFileIn(root, INDEX_RESERVE, new Uint8Array(size))
  } catch {
    // No room for it now: a later save of the list makes it.
  }
}

// ── App-level (non-project) JSON ──────────────────────────────────────────────
// Files in the `websfm/` root that belong to the installation rather than to a
// project — today just `core/crs.js`'s fetched-proj4-definition cache. Exposed so
// that cache goes through the same per-path write queue as everything else
// instead of hand-rolling its own createWritable (which raced itself whenever two
// unknown CRS codes resolved at once, and swallowed the swap-file error).

export async function readAppJson(filename) {
  const root = await getRoot()
  return readJson(root, filename)
}

export async function writeAppJson(filename, data) {
  return trackPersistence('writeAppJson:' + String(filename), async () => {
    const root = await getRoot()
    await writeJson(root, filename, data)
  })
}

// ── Datum grids ──────────────────────────────────────────────────────────────
// Grid shift files the user loaded for a CRS (core/crs.js addDatumGrid), in
// `websfm/datum-grids/`, one file per grid under the name its definitions give in
// `+nadgrids` (encoded, so a name is always one file name). App-wide: a grid serves
// every project in its area. Readable from a worker, which loads them itself.
const GRID_DIR = 'datum-grids'
const gridFile = (name) => encodeURIComponent(name)
async function gridDir(create) {
  const root = await getRoot()
  try {
    return await root.getDirectoryHandle(GRID_DIR, { create })
  } catch (error) {
    if (!create && error?.name === 'NotFoundError') return null
    throw error
  }
}

/** A stored grid's bytes (ArrayBuffer), or null. */
export async function readDatumGrid(name) {
  const dir = await gridDir(false)
  if (!dir) return null
  try {
    return await (await (await dir.getFileHandle(gridFile(name))).getFile()).arrayBuffer()
  } catch (error) {
    if (error?.name === 'NotFoundError') return null
    throw error
  }
}

export async function writeDatumGrid(name, bytes) {
  return trackPersistence('writeDatumGrid:' + String(name), async () => {
    await writeFileIn(await gridDir(true), gridFile(name), bytes)
  })
}

/** The stored grids: [{ name, bytes }]. */
export async function listDatumGrids() {
  const dir = await gridDir(false)
  if (!dir) return []
  const out = []
  for await (const [file, handle] of dir.entries()) {
    if (handle.kind !== 'file') continue
    out.push({ name: decodeURIComponent(file), bytes: (await handle.getFile()).size })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export async function removeDatumGrids() {
  const root = await getRoot()
  await root.removeEntry(GRID_DIR, { recursive: true }).catch((error) => {
    if (error?.name !== 'NotFoundError') throw error
  })
}

// ── Project ───────────────────────────────────────────────────────────────────

export async function readProject(projectId) {
  try {
    const dir = await getProjectDir(projectId)
    return await readJsonStrict(dir, 'project.json')
  } catch {
    return null
  }
}

// project.json has two writers: the images store rewrites it whole from memory,
// and the projects store changes the name or CRS. One lock per project serialises
// them, and updateProject reads inside it, so a rename never writes back an image
// list that a concurrent sync has already replaced.
// A document without `formatVersion` is stamped with the current one (core/projectFormat.js);
// a copied one (a connected folder, an imported .websfm) keeps the version it has.
export async function writeProject(projectId, data) {
  return trackPersistence('writeProject:' + String(projectId), () =>
    persistenceLock(`project:${projectId}`, async () => {
      const dir = await getProjectDir(projectId, true)
      await writeJson(dir, 'project.json', { ...data, formatVersion: data.formatVersion ?? PROJECT_FORMAT_VERSION })
    }),
  )
}

// Read-modify-write: `update(data)` returns the new document. False when there is
// no project.json to update, or its content is damaged; one that cannot be read just now
// throws, so the change stays an unsaved one to try again rather than being lost.
export async function updateProject(projectId, update) {
  return trackPersistence('updateProject:' + String(projectId), () =>
    persistenceLock(`project:${projectId}`, async () => {
      const dir = await getProjectDir(projectId)
      const data = await readJsonStrict(dir, 'project.json').catch((error) => {
        if (error instanceof SyntaxError) return null
        throw error
      })
      if (!data) return false
      await writeJson(dir, 'project.json', update(data))
      return true
    }),
  )
}

// Remove the project's OPFS tree. A folder-backed project has none — its files
// are on the user's disk, and deleting them is not ours to do (the store forgets
// the project instead and says so). This is why the check is here rather than at
// the call site: every path into deletion has to obey it.
export async function deleteProject(projectId) {
  return trackPersistence('deleteProject:' + String(projectId), async () => {
    if (projectRoots.has(projectId)) return
    const root = await getRoot()
    const projects = await root.getDirectoryHandle('projects', { create: true })
    await projects.removeEntry(projectId, { recursive: true }).catch(ignoreMissing)
  })
}

// Empty a folder WebSfM filled itself (a project file unpacked into a folder that
// was empty, whose unpack failed). Never called on a folder that held anything before.
export async function clearDirectory(dirHandle) {
  const names = []
  for await (const name of dirHandle.keys()) names.push(name)
  for (const name of names) await dirHandle.removeEntry(name, { recursive: true }).catch(ignoreMissing)
}

// Delete the OPFS tree regardless of any registered folder root — used by the
// OPFS→folder migration once the copy has been verified, where the source is
// known to be the OPFS tree even though the root is by then re-registered.
export async function deleteOpfsProjectTree(projectId) {
  return trackPersistence('deleteOpfsProjectTree:' + String(projectId), async () => {
    const root = await getRoot()
    const projects = await root.getDirectoryHandle('projects', { create: true })
    await projects.removeEntry(projectId, { recursive: true }).catch(ignoreMissing)
  })
}

// ── Whole-project file walk / write ───────────────────────────────────────────
// The per-project directory IS the project format: `project.json` + the sidecar
// trees below. These two helpers treat it as one opaque tree, which is what lets
// a project be zipped into a `.websfm` file (core/io/projectArchive.js) and, in
// future, copied between storage backends — without either of them knowing what
// any individual file means.
//
// `walkProjectFiles` yields `{ relPath, file, handle }` depth-first, `relPath` always
// '/'-joined and relative to the project dir. `skip(relPath, kind)` is consulted
// for both files and directories, so skipping a directory prunes the subtree
// (that is what makes "exclude derived data" cheap rather than a per-file test).

// Chromium's swap file for a write in progress (`<name>.crswap`, renamed over the
// file when the write closes): never project data, and gone a moment later. A file
// removed while the walk runs is skipped too, so a walk during writes neither counts
// nor copies what is not there.
const isSwapFile = (name) => name.endsWith('.crswap')
async function* walkDir(dir, prefix, skip) {
  for await (const [name, handle] of dir) {
    const relPath = prefix ? `${prefix}/${name}` : name
    if (skip?.(relPath, handle.kind)) continue
    if (handle.kind === 'directory') yield* walkDir(handle, relPath, skip)
    else if (!isSwapFile(name)) {
      let file
      try {
        file = await handle.getFile()
      } catch (err) {
        ignoreMissing(err)
        continue
      }
      yield { relPath, file, handle }
    }
  }
}

export async function* walkProjectFiles(projectId, { skip = null } = {}) {
  let dir
  try {
    dir = await getProjectDir(projectId)
  } catch {
    return // no such project — an empty walk, matching the "absence is empty" convention
  }
  yield* walkDir(dir, '', skip)
}

// ── Binary documents as one unit (the .websfm save, utils/projectFile.js) ─────
// A binary document (binaryDocument.js) is a metadata file plus the generation files
// it names, and a save replaces the metadata and then collects the old generation.
// A walk taken minutes earlier can therefore pair one save's metadata with another's
// files. The project file archives each document as a unit instead: under the lock
// its readers and writers hold (so no save commits or collects meanwhile), it reads
// the metadata and the files that metadata names.
//
// `binaryDocumentLockKey(projectId, relPath)` → the lock of the document whose metadata
// is at `relPath`, or null when `relPath` is not one. `binaryDocumentOf(relPath)` → the
// metadata path a generation file (`<doc>.<generation>.<key>.bin`) belongs to, or null.
const BINARY_DOCUMENTS = [
  { re: /^reconstruction\/reconstruction\.json$/, lock: (id) => `reconstruction:${id}` },
  // Before format version 3 (core/projectLayout.js): its binary files may still be there.
  { re: /^reconstruction\.json$/, lock: (id) => `reconstruction:${id}` },
  { re: /^matches\/matches\.json$/, lock: (id) => `matches:${id}` },
  { re: /^products\/([^/]+)\.json$/, lock: (id, m) => `product:${id}:${m[1]}` },
]

export function binaryDocumentLockKey(projectId, relPath) {
  for (const { re, lock } of BINARY_DOCUMENTS) {
    const m = re.exec(String(relPath))
    if (m) return lock(projectId, m)
  }
  return null
}

export function binaryDocumentOf(relPath) {
  const m = /^(.+?\.json)\.[^/]+\.bin$/.exec(String(relPath))
  return m && binaryDocumentLockKey('', m[1]) ? m[1] : null
}

/** Run `work` under the lock of the binary document at `relPath` (see above). */
export function withBinaryDocumentLock(projectId, relPath, work) {
  const key = binaryDocumentLockKey(projectId, relPath)
  if (!key) throw new Error(`not a binary document: ${relPath}`)
  return persistenceLock(key, work)
}

/** The project file at `relPath` ('/'-joined) as a File snapshot, or null when absent. */
export async function getProjectFile(projectId, relPath) {
  const parts = String(relPath).split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) throw new Error(`unsafe project path "${relPath}"`)
  try {
    let dir = await getProjectDir(projectId)
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    return await (await dir.getFileHandle(parts[parts.length - 1])).getFile()
  } catch (error) {
    if (error?.name === 'NotFoundError' || error?.name === 'TypeMismatchError') return null
    throw error
  }
}

/**
 * Remove the project file at `relPath` ('/'-joined; Project Settings ▸ Check files). A binary
 * part goes under its document's lock, so it never races a save of that document; a
 * file already gone is not an error.
 */
export async function removeProjectFile(projectId, relPath) {
  const parts = String(relPath).split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) throw new Error(`unsafe project path "${relPath}"`)
  const remove = async () => {
    let dir = await getProjectDir(projectId)
    try {
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    } catch (error) {
      return ignoreMissing(error)
    }
    await removeFileIn(dir, parts[parts.length - 1])
  }
  return trackPersistence('removeProjectFile:' + String(projectId) + ':' + relPath, () =>
    binaryDocumentOf(relPath) ? withBinaryDocumentLock(projectId, binaryDocumentOf(relPath), remove) : remove(),
  )
}

// Remove only artifacts that are safe to regenerate. Source images,
// keypoints/matches, masks, sparse/dense clouds, GCPs, and imports are retained.
// This is also the exact set omitted by "exclude cached/derived data" archives.
export async function deleteProjectDerived(projectId) {
  return trackPersistence('deleteProjectDerived:' + String(projectId), async () => {
    const dir = await getProjectDir(projectId)
    for (const name of ['images-derived', 'depthmaps']) {
      await dir.removeEntry(name, { recursive: true }).catch(ignoreMissing)
    }
    await deleteProducts(projectId)
  })
}

// Write one file at `relPath` inside the project dir, creating intermediate
// directories. `data` is anything createWritable() accepts (Blob / ArrayBuffer /
// TypedArray / string). Rejects traversal outside the project dir — `relPath`
// can come from a zip entry name, which is attacker-controlled data.
export async function writeProjectFile(projectId, relPath, data) {
  return trackPersistence('writeProjectFile:' + String(projectId) + ':' + String(relPath), async () => {
    const dir = await getProjectDir(projectId, true)
    await writeFileAt(dir, relPath, data)
  })
}

// ── Directory-handle utilities (folder-backed projects / migration) ───────────
// These take a raw FileSystemDirectoryHandle rather than a project id, because
// migration has to hold BOTH roots at once — the registry can only name one.

export async function writeFileAt(dirHandle, relPath, data) {
  return trackPersistence('writeFileAt:' + String(relPath), async () => {
    const parts = String(relPath)
      .split('/')
      .filter((p) => p !== '' && p !== '.')
    if (!parts.length || parts.some((p) => p === '..')) {
      throw new Error(`writeFileAt: unsafe path "${relPath}"`)
    }
    let dir = dirHandle
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true })
    await writeFileIn(dir, parts[parts.length - 1], data)
  })
}

export async function readJsonAt(dirHandle, filename) {
  return readJson(dirHandle, filename)
}

export async function dirIsEmpty(dirHandle) {
  for await (const _ of dirHandle.keys()) return false // eslint-disable-line no-unused-vars
  return true
}

// The raw OPFS location of a project, ignoring any registered folder root. Only
// migration needs this — everything else must go through getProjectDir so it
// honours the backend the project is actually on.
export async function getOpfsProjectDir(projectId, create = false) {
  const root = await getRoot()
  const projects = await root.getDirectoryHandle('projects', { create: true })
  return projects.getDirectoryHandle(projectId, { create })
}

// Copy every file under `from` into `to`, preserving the layout. Returns
// { files, bytes }. Verified by the caller (byte totals) before it deletes the
// source — a half-copied project must never be the only copy.
// `copyTreeKey`: the key a failed copy is listed under (utils/persistence.js).
export const copyTreeKey = (from) => 'copyTree:' + String(from)
export async function copyTree(from, to, { onProgress = null, skip = null } = {}) {
  return trackPersistence(copyTreeKey(from), async () => {
    let files = 0
    let bytes = 0
    for await (const { relPath, file } of walkDir(from, '', skip)) {
      await writeFileAt(to, relPath, file)
      files++
      bytes += file.size
      onProgress?.({ files, bytes, label: relPath })
    }
    return { files, bytes }
  })
}

// Total file count + byte size of a tree, for verifying a copy.
export async function measureTree(dirHandle, { skip = null } = {}) {
  let files = 0
  let bytes = 0
  for await (const { file } of walkDir(dirHandle, '', skip)) {
    files++
    bytes += file.size
  }
  return { files, bytes }
}

// Map path → when it was last written, for each file of a tree.
export async function treeStamps(dirHandle, { skip = null } = {}) {
  const stamps = new Map()
  for await (const { relPath, file } of walkDir(dirHandle, '', skip)) stamps.set(relPath, file.lastModified)
  return stamps
}

// Remove an entry of a directory, a folder with all in it; none there is fine.
export async function removeEntryAt(dirHandle, name) {
  await dirHandle.removeEntry(name, { recursive: true }).catch(ignoreMissing)
}

// A small picture of the project's 3D view, for the project list
// (composables/useProjectPreview.js). Not part of the project document: a project
// without one simply shows none.
export const PREVIEW_FILE = 'preview.jpg'
export async function saveProjectPreview(projectId, blob) {
  await writeFileIn(await getProjectDir(projectId, true), PREVIEW_FILE, blob)
}
// The picture in a project's directory (getProjectDir, or the folder the list may read),
// or null.
export async function loadProjectPreview(dir) {
  try {
    return await (await dir.getFileHandle(PREVIEW_FILE)).getFile()
  } catch {
    return null
  }
}
