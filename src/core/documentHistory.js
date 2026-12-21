// Earlier versions of a project's small documents (data/gcps.json, data/sensors.json …):
// before a save writes over a document, the version on disk is copied to
// internal/history/<stem>.<time>.json when the newest copy there is older than
// HISTORY_TUNING.minGapMinutes, and the copies past HISTORY_TUNING.versionsKept go,
// oldest first (utils/opfs/documents.js). Other ▸ Earlier Versions lists them and puts
// one back (composables/useDocumentHistory.js). `<time>` is when that version was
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

const count = (v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0)

/** What a version holds, in a few words (a message), or null when it cannot tell. */
export function versionSummary(doc, data) {
  if (!data || typeof data !== 'object') return null
  const n = {
    'gcps.json': () => count(data.gcps),
    'sensors.json': () => count(data.sensors),
    'poses.json': () => count(data.poses),
    'scalebars.json': () => count(data.bars),
    'measurements.json': () => count(data.records),
    'footprints.json': () => count(data.sets),
    'workflows.json': () => count(data.workflows),
  }[doc]?.()
  return n == null ? null : msg(`history.summary.${stemOf(doc)}`, { n })
}
