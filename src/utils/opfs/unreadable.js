// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A document there but unreadable when the project opened (base.js readJsonDocument)
// loads as none, and the store goes on without it, so it is never taken for missing
// and written over: its bytes are set aside as <stem>.unreadable.json first, and one
// whose bytes could not even be copied is held (`${projectId}/${path}`): a save or
// delete of it fails, which the Unsaved changes card shows, until a later open reads it.
import { readJsonDocument } from './base.js'

const held = new Set()
let unreadableSink = null
/** Who to tell of an unreadable document: ({ name, error, keptAs }) => void (the log). */
export function onUnreadableDocument(fn) {
  unreadableSink = fn
}

/** The document `folder`/`name` of a project (`dir` is that folder), or null. */
export async function loadGuarded(projectId, dir, folder, name) {
  const path = `${folder}/${name}`
  const key = `${projectId}/${path}`
  const read = await readJsonDocument(dir, name)
  if (!read.error) {
    held.delete(key)
    return read.data
  }
  if (!read.keptAs) held.add(key)
  unreadableSink?.({ name: path, error: read.error, keptAs: read.keptAs })
  return null
}

/** Throws while the document at `path` is held: before every save or delete of it. */
export function checkNotHeld(projectId, path) {
  if (held.has(`${projectId}/${path}`))
    throw new Error(
      `${path} could not be read when the project opened and is left as it was; reopen the project to load it`,
    )
}
