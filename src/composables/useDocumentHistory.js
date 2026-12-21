// Other ▸ Earlier Versions: the versions of the project's small documents kept in its
// history (core/documentHistory.js, utils/opfs/documents.js), and putting one back.
// The dialog (ProjectHistoryModal.vue) shows both.
import * as opfs from '../utils/opfs.js'
import { HISTORY_DOCUMENTS, versionSummary } from '../core/documentHistory.js'
import { flushPersistence } from '../utils/persistence.js'
import { useLog } from './useLog.js'

/** → [{ doc, versions: [{ name, time, bytes, summary }] }], documents in their usual order, newest version first. */
export async function listVersions(projectId) {
  const all = await opfs.listDocumentVersions(projectId)
  const groups = []
  for (const doc of HISTORY_DOCUMENTS) {
    const versions = []
    for (const v of all.filter((v) => v.doc === doc))
      versions.push({ ...v, summary: versionSummary(doc, await opfs.readDocumentVersion(projectId, v.name)) })
    if (versions.length) groups.push({ doc, versions })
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
      `Earlier version of ${version.doc} put back, as saved ${new Date(version.time).toISOString()}; ` +
        'the version it replaced is kept among the earlier versions',
      'success',
      'Project',
    )
    reopened = await reopen()
  } finally {
    if (!reopened) endSwitch()
  }
  return reopened
}
