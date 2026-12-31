// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Earlier versions of a project's small documents (data/gcps.json, data/sensors.json …):
// before a save writes over a document, the version on disk is copied to
// internal/history/<stem>.<time>.json when the newest copy there is older than
// HISTORY_TUNING.minGapMinutes, and the copies past HISTORY_TUNING.versionsKept go,
// oldest first (utils/opfs/documents.js). Project settings ▸ Automatic backups lists them and
// puts one back (composables/useDocumentHistory.js). `<time>` is when that version was
// saved, in ms since 1970.
import { HISTORY_TUNING } from './tuning.js'
import { DATA_DOCUMENTS } from './projectLayout.js'
import { msg } from './i18n/msg.js'

/** The documents that keep earlier versions, by file name in data/. */
export const HISTORY_DOCUMENTS = DATA_DOCUMENTS

const stemOf = (doc) => doc.replace(/\.json$/, '')

/** The file name of `doc`'s version saved at `time`. */
export function versionName(doc, time) {
  return `${stemOf(doc)}.${Math.round(time)}.json`
}

/** → { doc, time } for a version's file name, or null for any other name. */
export function parseVersionName(name) {
  const m = /^([a-z0-9_-]+)\.(\d{10,})\.json$/i.exec(String(name))
  if (!m) return null
  const doc = `${m[1]}.json`
  return HISTORY_DOCUMENTS.includes(doc) ? { doc, time: Number(m[2]) } : null
}

/**
 * Whether the version saved at `time` is copied before it is written over, given the
 * time of the newest version kept (null for none).
 */
export function shouldKeepVersion(time, newest, { minGapMs = HISTORY_TUNING.minGapMinutes * 60_000 } = {}) {
  if (!Number.isFinite(time)) return false
  if (newest == null) return true
  return time - newest >= minGapMs
}

/** The times of the versions to remove so that the newest `keep` stay. */
export function versionsToDrop(times, { keep = HISTORY_TUNING.versionsKept } = {}) {
  return [...times].sort((a, b) => b - a).slice(Math.max(0, keep))
}

// Where each document keeps its list, and what identifies an entry of it.
const LISTS = {
  'gcps.json': ['gcps', 'id'],
  'sensors.json': ['sensors', 'id'],
  'poses.json': ['poses', 'imageId'],
  'scalebars.json': ['bars', 'id'],
  'measurements.json': ['records', 'id'],
  'footprints.json': ['sets', 'id'],
  'vectors3d.json': ['lines', 'id'],
  'workflows.json': ['workflows', 'id'],
}
const listOf = (doc, data) => {
  const v = data?.[LISTS[doc]?.[0]]
  return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []
}

/** What a version holds, in a few words (a message), or null when it cannot tell. */
export function versionSummary(doc, data) {
  if (!data || typeof data !== 'object' || !LISTS[doc]) return null
  return msg(`history.summary.${stemOf(doc)}`, { n: listOf(doc, data).length })
}

/**
 * What happened to a document's entries between a version and now (`now` null: the
 * document is gone, so everything in the version was removed since).
 * @returns {{ added: number, removed: number, changed: number }|null}  null when the
 *   version cannot be read
 */
export function changesSince(doc, version, now) {
  if (!version || typeof version !== 'object' || !LISTS[doc]) return null
  const key = LISTS[doc][1]
  const before = new Map(listOf(doc, version).map((x, i) => [x?.[key] ?? `#${i}`, x]))
  let added = 0,
    changed = 0
  for (const [i, x] of listOf(doc, now).entries()) {
    const id = x?.[key] ?? `#${i}`
    if (!before.has(id)) added++
    else {
      if (JSON.stringify(before.get(id)) !== JSON.stringify(x)) changed++
      before.delete(id)
    }
  }
  return { added, removed: before.size, changed }
}

/** What restoring the version would do about them (a message): "Restoring brings back 3 …". */
export function changesText(changes) {
  if (!changes) return null
  const parts = ['removed', 'added', 'changed'].filter((k) => changes[k] > 0)
  return parts.length
    ? msg('history.effect', { list: parts.map((k) => msg(`history.change.${k}`, { n: changes[k] })) })
    : msg('history.same')
}
