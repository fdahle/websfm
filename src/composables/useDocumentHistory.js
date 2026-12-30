// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project settings ▸ Automatic backups: the versions of the project's small documents kept in
// its history (core/documentHistory.js, utils/opfs/documents.js), and putting one back.
// The dialog (ProjectHistoryModal.vue) shows both.
import * as opfs from '../utils/opfs.js'
import { HISTORY_DOCUMENTS, changesSince, versionSummary } from '../core/documentHistory.js'
import { flushPersistence } from '../utils/persistence.js'
import { useLog } from './useLog.js'

/**
 * → [{ doc, now, versions: [{ name, time, bytes, summary, changes }] }], documents in their
 * usual order, newest version first; `now` says what the document holds at the moment
 * (null: nothing), `changes` what happened between that version and now.
 */
export async function listVersions(projectId) {
  // The edits of the last moment count as now.
  await flushPersistence()
  const all = await opfs.listDocumentVersions(projectId)
  const groups = []
  for (const doc of HISTORY_DOCUMENTS) {
    const mine = all.filter((v) => v.doc === doc)
    if (!mine.length) continue
    const now = await opfs.loadDocument(projectId, doc)
    const versions = []
    for (const v of mine) {
      const data = await opfs.readDocumentVersion(projectId, v.name)
      versions.push({ ...v, summary: versionSummary(doc, data), changes: changesSince(doc, data, now) })
    }
    groups.push({ doc, now: versionSummary(doc, now), versions })
  }
  return groups
}

/**
 * Put `version` (from listVersions) back and read the project again. Saves are held
 * from before the write until the project is read, so no store writes its state as it
 * was over the version put back. `reopen()` reads the project again (→ false when it
 * could not); `holdSaves` and `endSwitch` are the projects store's.
 */
export async function restoreVersion(projectId, version, { reopen, holdSaves, endSwitch }) {
  const { log } = useLog()
  await flushPersistence()
  holdSaves()
  let reopened = false
  try {
    await opfs.restoreDocumentVersion(projectId, version.name)
    log(
      `Backup of ${version.doc} restored, as saved ${new Date(version.time).toISOString()}; ` +
        'what it replaced is kept among the automatic backups',
      'success',
      'Project',
    )
    reopened = await reopen()
  } finally {
    if (!reopened) endSwitch()
  }
  return reopened
}
