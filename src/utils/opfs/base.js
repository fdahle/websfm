// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The storage plumbing every other opfs module builds on: the OPFS root, a
// project's directory (OPFS or a picked folder), and serialized, quota-aware writes.

import { MAX_BUFFER_BYTES } from '../../core/bufferLimit.js'
import {
  LOCAL_MIN_BYTES,
  bigArrayCaps,
  chunksOf,
  isSharedArray,
  shareableArray,
  sharedArray,
} from '../../core/bigArray.js'
import { blobChunks } from '../blobParts.js'
import { KP_STRIDE } from '../../core/features/keypoints.js'

export const FLOATS_PER_KP = KP_STRIDE // x, y, nx, ny, scale, response (core/features/keypoints.js)

export async function getRoot() {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle('websfm', { create: true })
}

export async function readJson(dir, filename) {
  try {
    const fh = await dir.getFileHandle(filename)
    const file = await fh.getFile()
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}

/**
 * A JSON document that may be there but unreadable, which is not the same as missing:
 * a sync client (OneDrive, Dropbox) holding the file a moment, or a write cut short.
 * → { data } (null when the file is missing), or, when it is there and still cannot be
 * read or parsed after `tries` attempts, { data: null, error, keptAs }: its bytes copied
 * to `<stem>.unreadable.json` beside it (keptAs, the name, or null when even its bytes
 * could not be read), so a store that goes on without it cannot write over the only copy.
 */
export async function readJsonDocument(dir, filename, retries) {
  const read = await tryReadJson(dir, filename, retries)
  if (!read.error) return read
  const { error } = read
  const keptAs = unreadableName(filename)
  try {
    const bytes = await (await (await dir.getFileHandle(filename)).getFile()).arrayBuffer()
    // The file may have been let go since the last attempt: then it is read, not set aside.
    try {
      return { data: JSON.parse(new TextDecoder().decode(bytes)) }
    } catch {
      /* its content is damaged */
    }
    await writeBin(dir, keptAs, bytes)
    return { data: null, error, keptAs }
  } catch {
    return { data: null, error, keptAs: null }
  }
}

/** The name an unreadable document's bytes are kept under (readJsonDocument). */
export const unreadableName = (filename) => filename.replace(/\.json$/i, '') + '.unreadable.json'

// → { data } (null when the file is missing) or { error }, after `tries` attempts.
async function tryReadJson(dir, filename, { tries = 3, waitMs = 250 } = {}) {
  let error = null
  for (let k = 0; k < tries; k++) {
    if (k) await new Promise((r) => setTimeout(r, waitMs))
    try {
      const fh = await dir.getFileHandle(filename)
      return { data: JSON.parse(await (await fh.getFile()).text()) }
    } catch (e) {
      if (e?.name === 'NotFoundError') return { data: null }
      error = e
    }
  }
  return { error }
}

/**
 * A JSON file that is read to be written again, or whose absence means "none yet": null
 * only when it is missing. One that is there but cannot be read, after a few attempts,
 * throws (a SyntaxError when its content is damaged), so no caller takes it for missing
 * and writes over it.
 */
export async function readJsonStrict(dir, filename, retries) {
  const { data, error } = await tryReadJson(dir, filename, retries)
  if (error) throw error
  return data
}

// ── Serialized writes ─────────────────────────────────────────────────────────
// `createWritable()` does not write in place: Chromium stages the bytes in a
// sibling `<name>.crswap` file and renames it over the target on close(). Two
// writables open on the SAME file therefore collide on that one swap name, and
// the loser throws **"Failed to create swap file"** — reported from a
// folder-backed project on 2026-08-18, where the slower real-disk I/O widens the
// overlap window that OPFS usually wins by luck.
//
// Stores coalesce their own writes for their own reasons (useImagesStore.sync,
// useSensorsStore.save: fewer redundant rewrites), but the invariant is a
// property of this layer, not of any one store — a store cannot know that
// another one is mid-write, and every project JSON has call sites that can
// overlap. So EVERY write in this module goes through writeFileIn, which queues
// per file: writes to one path run in order, different paths still run in
// parallel.
//
// The key is `<containing dir name>/<filename>` — handles are re-created per
// call, so they cannot be compared, and this is stable for both OPFS and picked
// folders. Two projects with the same directory name would over-serialize, which
// costs nothing (only one project is open at a time) and is never wrong.
const fileLocks = new Map() // key → promise resolving when the queued write settles

async function withFileLock(key, fn) {
  const prev = fileLocks.get(key)
  // Run regardless of how the predecessor settled: a queue must not cancel the
  // writes behind a failed one.
  const run = prev
    ? prev.then(
        () => fn(),
        () => fn(),
      )
    : fn()
  const tail = run.then(
    () => {},
    () => {},
  )
  fileLocks.set(key, tail)
  try {
    return await run
  } finally {
    // Only the tail clears the entry, so a write that queued behind us keeps the
    // chain alive (and the map doesn't grow without bound).
    if (fileLocks.get(key) === tail) fileLocks.delete(key)
  }
}

/**
 * Write one file, serialized against every other write to the same path.
 * `data` null ⇒ create/truncate only. `append` seeks to the current end INSIDE
 * the lock — reading the size outside it is the same race one level up (two
 * appends would compute the same offset and one would overwrite the other).
 */
export async function writeFileIn(dir, filename, data, { append = false } = {}) {
  return withFileLock(`${dir.name}/${filename}`, async () => {
    try {
      const fh = await dir.getFileHandle(filename, { create: true })
      const size = append ? (await fh.getFile()).size : 0
      const writable = await fh.createWritable(append ? { keepExistingData: true } : undefined)
      try {
        if (append) await writable.seek(size)
        // A shared array (core/bigArray.js, a cloud past 2 GiB) is refused by write():
        // it goes in plain chunks.
        if (ArrayBuffer.isView(data) && isSharedArray(data)) for (const c of chunksOf(data)) await writable.write(c)
        else if (data != null) await writable.write(data)
        await writable.close()
      } catch (error) {
        await writable.abort?.().catch(() => {})
        throw error
      }
    } catch (error) {
      await dropEmpty(dir, filename)
      throw isStorageFull(error) || (await outOfSpace(data)) ? storageFullError(filename, error) : error
    }
  })
}

// A file is created before its first write, so one that failed leaves it empty: a reader would
// take it for data where there is none yet.
async function dropEmpty(dir, filename) {
  try {
    if (!(await (await dir.getFileHandle(filename)).getFile()).size) await dir.removeEntry(filename)
  } catch {
    // Not there, or not to be removed: the error to report is the write's.
  }
}

// Out of space: the browser's quota for this site (OPFS), or the disk under it or
// under a folder-backed project. The raw errors do not say what to do, so a write
// that fails this way says it here, once. Chromium names a plain over-quota write
// QuotaExceededError, but a write that runs out part-way (depth planes, 2026-10-17,
// both under a capped site quota and on a full filesystem) fails as AbortError
// "Failed to write data to data pipe": the bytes could not be put on disk. Neither
// case shows in navigator.storage.estimate(), so the space left is only a third test.
const PIPE_WRITE_FAILED = /failed to write data to data pipe/i
export const isStorageFull = (error) =>
  error?.name === 'QuotaExceededError' ||
  error?.storageFull === true ||
  (error?.name === 'AbortError' && PIPE_WRITE_FAILED.test(error?.message ?? ''))
async function outOfSpace(data) {
  try {
    const { usage, quota } = await navigator.storage.estimate()
    const bytes = data?.byteLength ?? data?.size ?? (typeof data === 'string' ? data.length : 0)
    return Number.isFinite(quota) && quota - usage < Math.max(bytes, 1 << 20)
  } catch {
    return false
  }
}
function storageFullError(filename, cause) {
  if (cause?.storageFull) return cause
  const err = new Error(
    'Storage is full: the browser or the disk refused to save project data. Free space (delete ' +
      'projects you no longer need, or Project settings… ▸ Clear derived data), or move this project to a folder on ' +
      `disk, then run the step again. (${filename})`,
  )
  err.name = 'QuotaExceededError'
  err.storageFull = true
  err.cause = cause
  return err
}

export async function writeJson(dir, filename, data) {
  await writeFileIn(dir, filename, JSON.stringify(data))
}

export async function writeBin(dir, filename, buffer) {
  await writeFileIn(dir, filename, buffer)
}

// Remove one file, in the same per-file queue as its writes; a file already gone is
// not an error. Two removals of one file that overlap make Chromium refuse one with
// NoModificationAllowedError (measured: 22 of 400 in a race), which is what Gradual
// selection hit when each image's depth preview and the bulk plane sweep deleted the
// same planes at once (2026-11-02).
export async function removeFileIn(dir, filename) {
  return withFileLock(`${dir.name}/${filename}`, async () => {
    try {
      await dir.removeEntry(filename)
    } catch (error) {
      if (error?.name !== 'NotFoundError') throw error
    }
  })
}

// Move file `name` of `fromDir` to `toDir` as `newName` (a rename when the two are one
// directory). Through FileSystemHandle.move where the browser has it, in its two-argument
// form, the one every engine with `move` takes (Safari has no move(name) or move(dir):
// "Not enough arguments"); where it has none, or refuses, the file is copied and the
// original removed, unless `copy` is false (a file too large to read whole: it throws).
// A file already at `newName` is replaced.
export async function moveFile(fromDir, name, toDir, newName = name, { copy = true } = {}) {
  const handle = await fromDir.getFileHandle(name)
  if (typeof handle.move === 'function') {
    try {
      await handle.move(toDir, newName)
      return
    } catch (error) {
      if (error?.name === 'NotFoundError' || !copy) throw error
      // Not on this storage or engine: copied below.
    }
  }
  if (!copy) throw new Error('this browser cannot move a file')
  await writeBin(toDir, newName, await (await handle.getFile()).arrayBuffer())
  await removeFileIn(fromDir, name)
}

// An ArrayBuffer; a file past the browser's largest ArrayBuffer (a cloud of more than
// 178 M points) comes as a shareable Uint8Array (core/bigArray.js) read in chunks, which
// readers take with viewAs. With `shared`, a file from LOCAL_MIN_BYTES comes in shared
// memory where the page is cross-origin isolated (a saved cloud, which workers then read
// uncopied), also as a Uint8Array.
export async function readBin(dir, filename, { shared = false } = {}) {
  const fh = await dir.getFileHandle(filename)
  const file = await fh.getFile()
  const toShared = shared && file.size >= LOCAL_MIN_BYTES && bigArrayCaps().shared
  if (file.size <= MAX_BUFFER_BYTES && !toShared) return file.arrayBuffer()
  const out = toShared ? sharedArray(Uint8Array, file.size) : shareableArray(Uint8Array, file.size)
  let off = 0
  for await (const chunk of blobChunks(file, { chunkBytes: 64 * 2 ** 20 })) {
    out.set(chunk, off)
    off += chunk.byteLength
  }
  return out
}

// ── Pluggable project root ────────────────────────────────────────────────────
// A project normally lives at OPFS `websfm/projects/{id}`, but it can instead be
// a directory the user picked on disk (File System Access). The two handle types
// expose the IDENTICAL async API, so registering a picked handle here is the
// whole of the feature: every helper below is untouched and neither knows which
// backend it is writing to.
//
// The project *index* (`websfm/index.json`) always stays in OPFS — it is the list
// of projects, not project content, and must be readable before any folder
// permission has been granted.
//
// Registration is runtime-only and deliberately not persisted here: the handle
// itself lives in IndexedDB (utils/handleStore.js), and re-registering it needs a
// permission check, which is the store's job.
export const projectRoots = new Map()

export function setProjectRoot(projectId, dirHandle) {
  projectRoots.set(projectId, dirHandle)
}

export function clearProjectRoot(projectId) {
  projectRoots.delete(projectId)
}

export async function getProjectDir(projectId, create = false) {
  const registered = projectRoots.get(projectId)
  // A folder-backed project's directory always exists — `create` is moot, and
  // honouring it would be wrong anyway (we must never mint a subdirectory named
  // after the project id inside the user's folder).
  if (registered) return registered
  const root = await getRoot()
  const projects = await root.getDirectoryHandle('projects', { create: true })
  return projects.getDirectoryHandle(projectId, { create })
}

export async function getSubDir(projectId, name) {
  const dir = await getProjectDir(projectId, true)
  return dir.getDirectoryHandle(name, { create: true })
}
