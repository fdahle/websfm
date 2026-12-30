// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Project settings ▸ Project storage ▸ Check files: reads the open project's folder for core/projectCheck.js
// and carries out the repairs it offers (ProjectFilesCheck.vue shows both).
import * as opfs from '../utils/opfs.js'
import { checkProject, depthIndexWithout } from '../core/projectCheck.js'
import { useLog } from './useLog.js'
import { pluralize } from '../core/textFormat.js'
import { formatBytes } from '../core/formatBytes.js'
import { holdDialogRun } from './useDialogBusy.js'
import { msg } from '../core/i18n/msg.js'

// The documents whose binary parts the check holds against the folder.
const BINARY_DOC =
  /^(reconstruction\/reconstruction\.json|reconstruction\.json|matches\/matches\.json|products\/[^/]+\.json)$/

async function readJsonFile(projectId, path) {
  const file = await opfs.getProjectFile(projectId, path).catch(() => null)
  if (!file) return null
  try {
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}

/** Check the project `projectId`. → core/projectCheck.js's result. */
export async function runProjectCheck(projectId) {
  const { log } = useLog()
  const release = holdDialogRun(msg('projectCheck.title'))
  try {
    const t0 = performance.now()
    const files = []
    for await (const { relPath, file } of opfs.walkProjectFiles(projectId))
      files.push({ path: relPath, bytes: file.size, modified: file.lastModified })
    const docs = {}
    for (const f of files) if (BINARY_DOC.test(f.path)) docs[f.path] = await readJsonFile(projectId, f.path)
    const present = new Set(files.map((f) => f.path))
    const project = await opfs.readProject(projectId).catch(() => null)
    const depthIndex = await opfs.loadDepthIndex(projectId).catch(() => null)
    // There but not read: what they list is unknown, so nothing they name is removed.
    const unreadable = [
      ...(present.has('project.json') && !project ? ['project.json'] : []),
      ...(present.has('depthmaps/index.json') && !depthIndex ? ['depthmaps/index.json'] : []),
    ]
    // A run journal: internal/runs/, or runs/ where an earlier version kept it.
    const journals = files.map((f) => /^(?:internal\/)?runs\/([^/]+)\.json$/.exec(f.path)?.[1]).filter(Boolean)
    const result = checkProject({
      files,
      docs,
      imageUuids: (project?.images ?? []).map((im) => im.uuid).filter(Boolean),
      depthIndex,
      journals,
      unreadable,
      now: Date.now(),
    })
    const count = (level) => result.findings.filter((f) => f.level === level).length
    const fixable = result.findings.filter((f) => f.fix)
    log(
      `Project check: ${pluralize(result.files, 'file')}, ${formatBytes(result.bytes)} in ` +
        `${((performance.now() - t0) / 1000).toFixed(1)} s; ` +
        (result.findings.length
          ? `${count('error')} missing, ${count('warn')} incomplete, ${count('info')} left over ` +
            `(${formatBytes(fixable.reduce((n, f) => n + f.bytes, 0))} could be freed)`
          : 'nothing missing, nothing left over'),
      count('error') ? 'warn' : 'info',
      'Project',
    )
    for (const f of result.findings)
      log(
        `Project check: ${f.kind}, ${f.paths.slice(0, 5).join(', ')}${f.paths.length > 5 ? ', …' : ''}`,
        'debug',
        'Project',
      )
    return result
  } finally {
    release()
  }
}

/**
 * Carry out the repairs of `findings` (those with a `fix`) in project `projectId`.
 * `onDepthIndex()` runs after the depth index changed (the store reads it again).
 * → { repaired, bytes } (items repaired, bytes freed)
 */
export async function repairProject(projectId, findings, { onDepthIndex } = {}) {
  const { log } = useLog()
  const release = holdDialogRun(msg('projectCheck.title'))
  const t0 = performance.now()
  let repaired = 0,
    bytes = 0,
    removed = 0
  try {
    for (const f of findings) {
      if (f.fix === 'remove') {
        for (const path of f.paths) {
          await opfs.removeProjectFile(projectId, path)
          removed++
        }
        bytes += f.bytes
        repaired++
      } else if (f.fix === 'dropDepthMaps') {
        const index = await opfs.loadDepthIndex(projectId)
        if (index) {
          await opfs.commitDepthIndex(projectId, depthIndexWithout(index, f.uuids))
          await onDepthIndex?.()
        }
        repaired++
      }
    }
    log(
      `Project repaired: ${pluralize(repaired, 'item')}, ${pluralize(removed, 'file')} removed, ` +
        `${formatBytes(bytes)} freed in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      'success',
      'Project',
    )
    return { repaired, bytes }
  } catch (err) {
    log(`Repairing the project failed: ${err?.message ?? err}; check it again to see what is left`, 'error', 'Project')
    throw err
  } finally {
    release()
  }
}
