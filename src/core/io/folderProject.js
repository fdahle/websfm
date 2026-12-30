// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Folder-backed projects — the pure rules. The handle plumbing is in
// utils/handleStore.js, the wiring in useProjectsStore.
//
// A "folder project" keeps its files in a directory the user picked on disk
// instead of in OPFS. The layout is byte-identical either way (see
// projectArchive.js), so this module owns only two things: which storage a
// project claims, and what to DO when opening one — a small state machine that
// is worth isolating because permissions are where this feature actually bites.

import { msg } from '../i18n/msg.js'

export const STORAGE_OPFS = 'opfs'
export const STORAGE_FOLDER = 'folder'

// Index entries written before folder support have no `storage` field; absent
// means the original backend.
export function projectStorage(entry) {
  return entry?.storage === STORAGE_FOLDER ? STORAGE_FOLDER : STORAGE_OPFS
}

export function isFolderProject(entry) {
  return projectStorage(entry) === STORAGE_FOLDER
}

// `showDirectoryPicker` is Chromium-only (Chrome/Edge/Opera — not Firefox, not
// Safari). Everything else keeps OPFS, which is why OPFS stays the default. Where
// a user chooses where a project lives, the folder option is shown disabled with
// the browsers it needs (FOLDER_BROWSERS), so
// users learn it exists; elsewhere (menus) it is hidden.
export const FOLDER_BROWSERS = 'Chrome, Edge or another Chromium-based browser'

// `win` defaults to the global scope (the window on the main thread; a worker has no picker).
export function folderStorageSupported(win = globalThis) {
  return !!win && typeof win.showDirectoryPicker === 'function'
}

/**
 * What should opening this project do?
 *
 * `permission` is the result of `queryPermission({ mode: 'readwrite' })` on the
 * stored handle, or null when there is no handle at all.
 *
 *   'open'      — go straight to the normal restore path
 *   'reconnect' — the handle is alive but not yet permitted. `requestPermission`
 *                 REQUIRES a user gesture, so this must surface as a button; a
 *                 silent retry here would simply be rejected.
 *   'repick'    — no usable handle (folder moved, deleted, or IndexedDB lost it).
 *                 Offer a fresh directory pick, or forgetting the project.
 * @param {{ entry?: *, handle?: *, permission?: * }} [opts]
 */
export function folderOpenPlan({ entry, handle = null, permission = null } = {}) {
  if (!isFolderProject(entry)) return { action: 'open', reason: 'opfs' }
  if (!handle) return { action: 'repick', reason: 'no-handle' }
  if (permission === 'granted') return { action: 'open', reason: 'granted' }
  if (permission === 'prompt') return { action: 'reconnect', reason: 'prompt' }
  // 'denied' still offers reconnect: the user can grant it from the prompt, and
  // presenting "repick" would wrongly imply the folder is gone.
  if (permission === 'denied') return { action: 'reconnect', reason: 'denied' }
  return { action: 'repick', reason: 'unreadable' }
}

// A picked folder is only adoptable as an existing project if it has a
// project.json. Anything else is either empty (fine — a new project can be
// created there) or someone else's directory (refuse; we would scatter files
// into it). → { ok, error } (error a message)
export function adoptFolderVerdict({ hasProjectJson, isEmpty }) {
  if (hasProjectJson) return { ok: true }
  if (isEmpty) return { ok: false, error: msg('error.folder.empty') }
  return { ok: false, error: msg('error.folder.foreign') }
}

// A folder chosen for a NEW project must be empty, or the user must have
// confirmed. websfm writes a whole tree into it and later prunes stale sidecars,
// so sharing it with unrelated files is not safe. → { ok, needsConfirm, error }
export function newFolderVerdict({ isEmpty, hasProjectJson, confirmed = false }) {
  if (hasProjectJson) {
    return { ok: false, error: msg('error.folder.hasProject') }
  }
  if (isEmpty) return { ok: true, needsConfirm: false }
  if (confirmed) return { ok: true, needsConfirm: false }
  return { ok: false, needsConfirm: true, error: msg('error.folder.notEmpty') }
}

// A copy is only trusted when both totals match. Used before the OPFS source
// tree is deleted — the one moment where getting this wrong loses data.
export function copyVerified(source, copied) {
  return !!source && !!copied && source.files === copied.files && source.bytes === copied.bytes
}

// The picker shows this next to a folder project. The full path is deliberately
// not available to web content — `handle.name` (the leaf directory) is all the
// platform exposes, so the label says "folder" to set expectations.
export function folderLabel(entry) {
  const name = entry?.folderName
  return name ? `folder: ${name}` : 'folder'
}

/**
 * Photos about to be added: should WebSfM offer to move the project to a folder first?
 * Only for a project in browser storage, in a browser that can write folders, once
 * (`asked`), and when the project's photos with the new ones reach `minBytes`.
 * → { offer, totalBytes, reason } — reason 'folder' | 'asked' | 'small' | 'no-folder-access' | 'offer'
 */
export function bigImportOffer({ entry, folderSupported, batchBytes, projectBytes = 0, minBytes, asked = false }) {
  const totalBytes = (batchBytes || 0) + (projectBytes || 0)
  const no = (reason) => ({ offer: false, totalBytes, reason })
  if (!entry || isFolderProject(entry)) return no('folder')
  if (asked) return no('asked')
  if (!(totalBytes >= minBytes)) return no('small')
  if (!folderSupported) return no('no-folder-access')
  return { offer: true, totalBytes, reason: 'offer' }
}
